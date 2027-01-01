import { Directive, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { GAMEBANANA_WAIT, LIBRARY_WAIT } from '../../core/config/app-shell.constants';
import { IPC_MESSAGE } from '../../core/ipc/ipc.constants';
import { IpcService } from '../../core/ipc/ipc.service';
import { BrowserService } from '../../core/services/browser.service';
import { CrashesService } from '../../core/services/crashes.service';
import { DownloadActivityService } from '../../core/services/download-activity.service';
import { LikesService } from '../../core/services/likes.service';
import { LoadoutService } from '../../core/services/loadout.service';
import { NewDownloadsService } from '../../core/services/new-downloads.service';
import { NsfwSettings } from '../../core/services/nsfw-settings';
import {
  CATALOG_SORTS,
  CatalogItem,
  CatalogPage,
  CatalogSort,
  ModKind,
  catalogTotalPages,
} from '../../models/catalog.model';
import { LocalDownload, LocalDownloadList } from '../../models/download.model';
import { formatBytes } from '../utils/format';
import { scrollMainToTop } from '../utils/scroll-main';
import {
  AuthorFilter,
  LIBRARY_FILTERS,
  LibraryFilter,
  libraryFollowsLoadout,
  libraryIds,
  libraryStatusLabel,
  matchesAuthor,
  parseCatalogPage,
  pinLibraryCards,
  showBackToPage as catalogShowBackToPage,
} from './library-filter';

/** What differs between Maps, Skins and Audio when they talk to the host. */
export interface LibraryPageConfig {
  kind: ModKind;
  catalogMessage: string;
  downloadMessage: string;
  applyMessage: string;
  resetMessage: string;
  loadError: string;
  downloadedNote: string;
}

/**
 * What the Maps, Skins and Audio pages show: the GameBanana catalog or the library on disk,
 * with search, sort, pages, likes, crash tags and the info dialog.
 */
@Directive()
export abstract class LibraryCatalog implements OnDestroy {
  protected readonly ipc = inject(IpcService);
  protected readonly loadout = inject(LoadoutService);
  private readonly likes = inject(LikesService);
  protected readonly crashes = inject(CrashesService);
  readonly nsfw = inject(NsfwSettings);
  protected readonly browser = inject(BrowserService);
  readonly downloadActivity = inject(DownloadActivityService);
  readonly newDownloads = inject(NewDownloadsService);
  readonly gameBananaWait = GAMEBANANA_WAIT;
  readonly libraryWait = LIBRARY_WAIT;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private loadToken = 0;
  readonly sorts = CATALOG_SORTS;
  readonly libraryFilters = LIBRARY_FILTERS;
  readonly libraryStatusLabel = libraryStatusLabel;
  readonly libraryFilter = signal<LibraryFilter>('disk');
  readonly authorFilter = signal<AuthorFilter | null>(null);
  readonly queryInput = signal('');
  readonly query = signal('');
  readonly sort = signal<CatalogSort>('newest');
  readonly items = signal<CatalogItem[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly page = signal(1);
  readonly lastPage = signal(1);
  readonly totalPages = signal(1);
  readonly totalCount = signal(0);
  readonly infoItem = signal<CatalogItem | null>(null);
  protected readonly downloadedIds = signal<ReadonlySet<number>>(new Set());
  protected readonly folders = signal<Record<number, string>>({});
  private readonly downloadedAt = signal<Record<number, string>>({});
  protected readonly sizeBytes = signal<Record<number, number>>({});
  readonly catalogBusy = computed(() => {
    if (this.loading() && this.shownItems().length > 0 && !this.isLibrary()) {
      return this.gameBananaWait;
    }
    return null;
  });
  readonly isLibrary = computed(() => this.libraryFilter() !== 'all');
  readonly diskCount = computed(() => this.downloadedIds().size);
  readonly showBackToPage = computed(() =>
    catalogShowBackToPage(this.lastPage(), this.page(), this.isLibrary()),
  );
  readonly shownItems = computed(() => {
    let list = this.filterItems(this.items());
    if (!this.isLibrary() && !this.nsfw.show()) {
      list = list.filter((item) => !item.nsfw);
    }
    const author = this.authorFilter();
    if (author) {
      list = list.filter((item) => matchesAuthor(item, author));
    }
    const query = this.isLibrary() ? this.queryInput().trim().toLowerCase() : '';
    if (query) {
      list = list.filter((item) => item.name.toLowerCase().includes(query));
    }
    return pinLibraryCards(list, this.likes.ids(this.kind), (id) => this.isNew(id));
  });

  constructor(protected readonly config: LibraryPageConfig) {
    // Also runs once at the start: that is the first load.
    effect(() => {
      this.downloadActivity.inventoryEpoch();
      untracked(() => this.loadLocal());
    });
    effect(() => {
      this.loadout.loadout();
      untracked(() => {
        if (libraryFollowsLoadout(this.libraryFilter())) {
          this.loadLibrary();
        }
      });
    });
  }

  get kind(): ModKind {
    return this.config.kind;
  }

  ngOnDestroy(): void {
    if (this.searchTimer !== undefined) {
      clearTimeout(this.searchTimer);
    }
  }

  isActive(modId: number): boolean {
    return this.loadout.activeIds(this.kind).has(modId);
  }

  isDownloaded(modId: number): boolean {
    return this.downloadedIds().has(modId) || this.isActive(modId);
  }

  isNew(modId: number): boolean {
    return this.newDownloads.isNew(this.kind, modId, this.downloadedAt()[modId]);
  }

  isLiked(modId: number): boolean {
    return this.likes.has(this.kind, modId);
  }

  toggleLike(mod: CatalogItem, event: Event): void {
    event.stopPropagation();
    const reload = this.libraryFilter() === 'liked';
    this.likes.toggle(this.kind, mod).then(() => {
      if (reload) {
        this.loadLibrary();
      }
    });
  }

  isCrashTagged(modId: number): boolean {
    return this.crashes.has(this.kind, modId);
  }

  crashNote(modId: number): string | null {
    return this.crashes.note(this.kind, modId);
  }

  toggleCrash(mod: CatalogItem, event: Event): void {
    event.stopPropagation();
    if (this.crashes.has(this.kind, mod.id)) {
      void this.crashes.toggle(this.kind, mod.id);
      return;
    }
    const note = this.crashes.askNote();
    if (note === undefined) {
      return;
    }
    void this.crashes.toggle(this.kind, mod.id, note);
  }

  diskSize(modId: number): string | null {
    const bytes = this.sizeBytes()[modId];
    if (bytes === undefined || bytes <= 0) {
      return null;
    }
    return formatBytes(bytes);
  }

  onQueryInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.queryInput.set(input.value);
    if (this.isLibrary()) {
      return;
    }
    if (this.searchTimer !== undefined) {
      clearTimeout(this.searchTimer);
    }
    this.searchTimer = setTimeout(() => {
      this.query.set(this.queryInput().trim());
      this.load(1);
    }, 350);
  }

  onSort(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const value = select.value as CatalogSort;
    if (value !== 'newest' && value !== 'liked' && value !== 'downloaded') {
      return;
    }
    this.sort.set(value);
    if (this.isLibrary()) {
      return;
    }
    this.load(1);
  }

  setLibraryFilter(id: LibraryFilter): void {
    if (this.libraryFilter() === id) {
      return;
    }
    this.leaveOnDisk();
    this.libraryFilter.set(id);
    if (id === 'all') {
      this.query.set(this.queryInput().trim());
      this.load(1, false);
      return;
    }
    this.loadLibrary();
  }

  moreFromAuthor(item: CatalogItem): void {
    if (!item.authorId && !item.author) {
      return;
    }

    this.closeInfo();
    this.authorFilter.set({ id: item.authorId ?? 0, name: item.author });
    this.queryInput.set('');
    this.query.set('');
    if (item.authorId) {
      this.leaveOnDisk();
      this.libraryFilter.set('all');
      this.load(1);
    }
  }

  clearAuthor(): void {
    if (!this.authorFilter()) {
      return;
    }
    this.authorFilter.set(null);
    if (!this.isLibrary()) {
      this.load(1);
    }
  }

  backToLastPage(): void {
    const last = this.lastPage();
    if (this.loading() || last <= 1) {
      return;
    }
    // The box may have changed in the library. Page 5 of the old search is not page 5 of the new one.
    const query = this.queryInput().trim();
    const page = query === this.query() ? last : 1;
    this.query.set(query);
    this.libraryFilter.set('all');
    this.load(page);
    scrollMainToTop();
  }

  goToPage(page: number): void {
    if (this.loading() || page < 1 || page > this.totalPages() || page === this.page()) {
      return;
    }
    this.load(page);
    scrollMainToTop();
  }

  jumpToPage(event: Event): void {
    const input = event.target as HTMLInputElement;
    const next = parseCatalogPage(input.value, this.totalPages());
    if (next === null) {
      input.value = String(this.page());
      return;
    }

    input.value = String(next);
    this.goToPage(next);
  }

  retry(): void {
    if (this.isLibrary()) {
      this.loadLibrary();
      return;
    }
    this.load(this.page());
  }

  openInfo(mod: CatalogItem): void {
    this.infoItem.set(mod);
  }

  closeInfo(): void {
    this.infoItem.set(null);
  }

  openProfile(url: string): void {
    if (!url.trim()) {
      return;
    }
    this.browser.open(url);
  }

  private leaveOnDisk(): void {
    if (this.libraryFilter() !== 'disk') {
      return;
    }

    this.newDownloads.markSeen(
      this.kind,
      [...this.downloadedIds()].filter((id) => this.isNew(id)),
    );
  }

  protected loadLocal(): void {
    this.ipc.request(IPC_MESSAGE.DOWNLOADS_LIST, { kind: this.kind }).then((reply) => {
      if (!reply.ok) {
        return;
      }
      const data = reply.payload as LocalDownloadList | undefined;
      const items = data?.items ?? [];
      this.downloadedIds.set(new Set(items.map((item) => item.id)));
      const sizes: Record<number, number> = {};
      const folders: Record<number, string> = {};
      const times: Record<number, string> = {};
      for (const item of items) {
        folders[item.id] = item.folder;
        if (item.sizeBytes !== undefined) {
          sizes[item.id] = item.sizeBytes;
        }
        if (item.downloadedUtc) {
          times[item.id] = item.downloadedUtc;
        }
      }
      this.folders.set(folders);
      this.sizeBytes.set(sizes);
      this.downloadedAt.set(times);
      this.onDiskRead(items);
      if (this.isLibrary()) {
        this.loadLibrary();
      }
    });
  }

  protected loadLibrary(): void {
    const ids = libraryIds(
      this.libraryFilter(),
      this.downloadedIds(),
      this.loadout.activeIds(this.kind),
      this.likes.ids(this.kind),
    );
    const token = ++this.loadToken;
    this.loading.set(true);
    this.error.set(null);
    this.onLoadStart();
    if (ids.length === 0) {
      this.items.set([]);
      this.page.set(1);
      this.totalCount.set(0);
      this.totalPages.set(1);
      this.loading.set(false);
      return;
    }

    this.ipc
      .request(IPC_MESSAGE.CATALOG_BY_IDS, { kind: this.kind, ids })
      .then((reply) => {
        if (token !== this.loadToken) {
          return;
        }
        if (!reply.ok) {
          this.error.set(reply.error ?? 'Could not load library.');
          return;
        }
        const data = reply.payload as CatalogPage | undefined;
        const list = this.prepareItems(data?.items ?? []);
        this.items.set(list);
        this.page.set(1);
        this.totalCount.set(list.length);
        this.totalPages.set(1);
      })
      .catch((error: unknown) => {
        if (token !== this.loadToken) {
          return;
        }
        this.error.set(error instanceof Error ? error.message : 'Could not load library.');
      })
      .finally(() => {
        if (token === this.loadToken) {
          this.loading.set(false);
        }
      });
  }

  protected load(page: number, rememberPage = true): void {
    if (this.isLibrary()) {
      this.loadLibrary();
      return;
    }
    const token = ++this.loadToken;
    this.loading.set(true);
    this.error.set(null);
    this.onLoadStart();

    this.ipc
      .request(this.config.catalogMessage, {
        page,
        query: this.query(),
        sort: this.sort(),
        authorId: this.authorFilter()?.id ?? 0,
        ...this.catalogFilter(),
      })
      .then((reply) => {
        if (token !== this.loadToken) {
          return;
        }
        if (!reply.ok) {
          this.error.set(reply.error ?? this.config.loadError);
          this.onCatalogFailed();
          return;
        }

        const data = reply.payload as CatalogPage | undefined;
        if (!data) {
          this.error.set('Empty catalog response.');
          this.onCatalogFailed();
          return;
        }

        this.items.set(this.prepareItems(data.items));
        this.page.set(data.page);
        if (rememberPage) {
          this.lastPage.set(data.page);
        }
        this.totalCount.set(data.totalCount);
        this.totalPages.set(catalogTotalPages(data));
      })
      .catch((error: unknown) => {
        if (token !== this.loadToken) {
          return;
        }
        this.error.set(error instanceof Error ? error.message : this.config.loadError);
        this.onCatalogFailed();
      })
      .finally(() => {
        if (token === this.loadToken) {
          this.loading.set(false);
        }
      });
  }

  // Hooks: what a page can add. The defaults do nothing.

  /** Extra filter on the cards already loaded. */
  protected filterItems(list: CatalogItem[]): CatalogItem[] {
    return list;
  }

  /** Extra fields for the catalog request. */
  protected catalogFilter(): Record<string, unknown> {
    return {};
  }

  /** The library or a catalog page starts to load. */
  protected onLoadStart(): void {}

  protected onCatalogFailed(): void {}

  /** Completes the cards just received, before they show. */
  protected prepareItems(list: CatalogItem[]): CatalogItem[] {
    return list;
  }

  protected onDiskRead(_items: LocalDownload[]): void {}
}
