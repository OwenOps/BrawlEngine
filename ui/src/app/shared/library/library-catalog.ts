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

}
