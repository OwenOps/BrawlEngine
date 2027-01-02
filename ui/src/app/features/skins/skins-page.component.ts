import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { JAVA_DOWNLOAD_URL } from '../../core/config/app-shell.constants';
import { IPC_MESSAGE } from '../../core/ipc/ipc.constants';
import { IpcEnvelope } from '../../core/ipc/ipc.service';
import { FfdecTools } from '../../models/apply.model';
import { CatalogItem } from '../../models/catalog.model';
import { AuthorCreditComponent } from '../../shared/components/author-credit/author-credit.component';
import { LibraryHeaderComponent } from '../../shared/components/library-header/library-header.component';
import { LibraryResultsComponent } from '../../shared/components/library-results/library-results.component';
import { ModCardComponent } from '../../shared/components/mod-card/mod-card.component';
import { ModDetailsComponent } from '../../shared/components/mod-details/mod-details.component';
import { ModLinesComponent } from '../../shared/components/mod-lines/mod-lines.component';
import { LibraryPage } from '../../shared/library/library-page';
import { SKIN_LEGENDS } from './skin-legends';

/** Skins. Its own part: the legend filter, the store skin each pack needs, and Java for FFDec. */
@Component({
  selector: 'app-skins-page',
  standalone: true,
  imports: [LibraryHeaderComponent, LibraryResultsComponent, ModCardComponent, ModDetailsComponent, ModLinesComponent, AuthorCreditComponent],
  templateUrl: './skins-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SkinsPageComponent extends LibraryPage {
  readonly skinLegends = SKIN_LEGENDS;
  readonly legendId = signal(0);
  readonly targetsBusy = signal(false);
  readonly tools = signal<FfdecTools | null>(null);
  readonly toolsLoading = signal(false);
  readonly pickingTools = signal(false);
  private targetsById = new Map<number, { skinTarget: string | null; description: string | null }>();
  private readonly stopSkinTargets: () => void;

  constructor() {
    super({
      kind: 'skins',
      catalogMessage: IPC_MESSAGE.CATALOG_SKINS,
      downloadMessage: IPC_MESSAGE.SKIN_DOWNLOAD,
      applyMessage: IPC_MESSAGE.SKIN_APPLY,
      resetMessage: IPC_MESSAGE.SKIN_RESET,
      loadError: 'Could not load skins.',
      downloadedNote: 'Downloaded. Apply writes sprites into the game SWFs.',
    });
    this.stopSkinTargets = this.ipc.on(IPC_MESSAGE.CATALOG_SKIN_TARGETS, (msg) =>
      this.applySkinTargets(msg),
    );
    this.loadTools();
  }

  override ngOnDestroy(): void {
    this.stopSkinTargets();
    super.ngOnDestroy();
  }

  /** Unlike maps and sounds: an applied skin without its files can be downloaded again. */
  override isDownloaded(modId: number): boolean {
    return this.downloadedIds().has(modId);
  }

  onLegendFilter(event: Event): void {
    const id = Number((event.target as HTMLSelectElement).value);
    if (!Number.isFinite(id)) {
      return;
    }
    this.setLegendFilter(id);
  }

  setLegendFilter(id: number): void {
    if (this.legendId() === id) {
      return;
    }
    this.legendId.set(id);
    if (this.isLibrary()) {
      return;
    }
    this.load(1);
  }

  skinTargetLine(item: CatalogItem): string | null {
    const target = item.skinTarget?.trim();
    if (!target) {
      return null;
    }

    // Mod pages often paste the wiki link next to the skin name.
    const name = target.replace(/\s*\(https?:[^)]*\)/g, '');
    return target === 'Default' ? 'Default skin' : 'Needs ' + name;
  }

  canSearchSkinTarget(item: CatalogItem): boolean {
    const target = item.skinTarget?.trim();
    return !!target && target !== 'Default';
  }

  openSkinTargetImages(item: CatalogItem, event: Event): void {
    event.stopPropagation();
    const target = item.skinTarget?.trim();
    if (!target || target === 'Default') {
      return;
    }
    this.browser.openSkinImages(target);
  }

  pickJava(): void {
    this.pickTools('java');
  }

  retryTools(): void {
    this.loadTools();
  }

  openJavaDownload(): void {
    this.browser.open(JAVA_DOWNLOAD_URL);
  }

  protected override hasOtherWork(): boolean {
    return this.pickingTools() || this.toolsLoading();
  }

  protected override filterItems(list: CatalogItem[]): CatalogItem[] {
    const legend = this.isLibrary() && this.skinLegends.find((row) => row.id === this.legendId());
    return legend ? list.filter((item) => item.category === legend.label) : list;
  }

  protected override catalogFilter(): Record<string, unknown> {
    return { categoryId: this.legendId() };
  }

  protected override onLoadStart(): void {
    this.targetsBusy.set(!this.isLibrary());
  }

  protected override onCatalogFailed(): void {
    this.targetsBusy.set(false);
  }

  protected override prepareItems(list: CatalogItem[]): CatalogItem[] {
    if (this.isLibrary()) {
      return list;
    }
    if (list.length === 0) {
      this.targetsBusy.set(false);
    }
    // The targets push can arrive before this reply when the host already had them.
    return this.withTargets(list);
  }

  private applySkinTargets(msg: IpcEnvelope): void {
    const data = msg.payload as
      | { items?: { id: number; skinTarget?: string | null; description?: string | null }[] }
      | undefined;
    const rows = data?.items ?? [];
    if (rows.length === 0) {
      this.targetsBusy.set(false);
      return;
    }

    this.targetsById = new Map(
      rows.map((row) => [
        row.id,
        { skinTarget: row.skinTarget ?? null, description: row.description ?? null },
      ]),
    );
    this.items.update((list) => this.withTargets(list));
    this.targetsBusy.set(false);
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

  onLegendFilter(event: Event): void {
    const id = Number((event.target as HTMLSelectElement).value);
    if (!Number.isFinite(id)) {
      return;
    }
    this.setLegendFilter(id);
  }

  setLibraryFilter(id: LibraryFilter): void {
    if (this.libraryFilter() === id) {
      return;
    }
    this.leaveOnDisk();
    this.libraryFilter.set(id);
    if (id === 'all') {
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
    this.libraryFilter.set('all');
    this.load(last);
    scrollMainToTop();
  }

  setLegendFilter(id: number): void {
    if (this.legendId() === id) {
      return;
    }
    this.legendId.set(id);
    if (this.isLibrary()) {
      return;
    }
    this.load(1);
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

  openInfo(item: CatalogItem): void {
    this.infoItem.set(item);
  }

  closeInfo(): void {
    this.infoItem.set(null);
  }

  @HostListener('document:keydown.escape')
  closeInfoOnEscape(): void {
    if (this.addOpen()) {
      this.closeAdd();
      return;
    }
    if (this.applySelectedOpen()) {
      this.closeApplySelected();
      return;
    }
    if (this.infoItem()) {
      this.closeInfo();
    }
  }

  openProfile(url: string): void {
    if (!url.trim()) {
      return;
    }
    this.browser.open(url);
  }

  openDownloadsFolder(): void {
    this.browser.openDownloads('skins');
  }

  openAddZip(): void {
    this.openAdd('zip');
  }

  openAddUrl(): void {
    this.openAdd('url');
  }

  closeAdd(): void {
    this.addOpen.set(false);
  }

  confirmAdd(id: number): void {
    this.addOpen.set(false);
    if (this.addMode() === 'zip') {
      this.importFromDisk(id);
      return;
    }
    this.startDownload(id);
  }

  private openAdd(mode: AddModMode): void {
    if (this.isBusy()) {
      return;
    }
    this.addMode.set(mode);
    this.addOpen.set(true);
  }

  private importFromDisk(id: number): void {
    this.importing.set(true);
    this.browser.importZip('skins', id).then((status) => {
      if (status === 'ok') {
        this.setNote(id, 'Copied from disk. You can Apply.');
        this.newDownloads.forget('skins', id);
        this.loadLocal();
        this.downloadActivity.notifyInventoryChanged();
      } else if (status === 'fail') {
        this.setNote(id, 'Could not copy those files.');
      }
    }).finally(() => this.importing.set(false));
  }

  pickJava(): void {
    this.pickTools('java');
  }

  retryTools(): void {
    this.loadTools();
  }

  openJavaDownload(): void {
    this.browser.open(JAVA_DOWNLOAD_URL);
  }

  private pickTools(kind: 'java'): void {
    if (this.pickingTools()) {
      return;
    }
    this.pickingTools.set(true);
    this.ipc
      .request(IPC_MESSAGE.SKINS_TOOLS_PICK, { kind })
      .then((reply) => {
        if (!reply.ok) {
          return;
        }
        this.tools.set((reply.payload as FfdecTools | undefined) ?? null);
      })
      .finally(() => {
        this.pickingTools.set(false);
      });
  }

  download(item: CatalogItem): void {
    this.startDownload(item.id);
  }

  private startDownload(id: number): void {
    if (this.isDownloading(id)) {
      return;
    }
    this.downloadingIds.update((ids) => new Set(ids).add(id));
    this.ipc
      .request(IPC_MESSAGE.SKIN_DOWNLOAD, { id })
      .then((reply) => {
        if (!reply.ok) {
          this.setNote(id, reply.error ?? 'Download failed.');
          this.folders.update((map) => {
            const next = { ...map };
            delete next[id];
            return next;
          });
          this.loadLocal();
          return;
        }
        const result = reply.payload as DownloadResult | undefined;
        if (result?.folder) {
          this.folders.update((map) => ({ ...map, [id]: result.folder }));
        }
        this.setNote(id, 'Downloaded. Apply writes sprites into the game SWFs.');
        this.newDownloads.forget('skins', id);
        this.loadLocal();
        if (this.isLibrary()) {
          this.loadLibrary();
        }
      })
      .catch((error: unknown) => {
        this.setNote(id, error instanceof Error ? error.message : 'Download failed.');
        this.loadLocal();
      })
      .finally(() => {
        this.downloadingIds.update((ids) => {
          const next = new Set(ids);
          next.delete(id);
          return next;
        });
        this.downloadActivity.clear('skins', id);
        this.downloadActivity.notifyInventoryChanged();
      });
  }

  cancelDownload(item: CatalogItem): void {
    this.downloadActivity.cancel('skins', item.id);
  }

  openFolder(item: CatalogItem): void {
    const path = this.folders()[item.id];
    if (!path) {
      return;
    }
    void this.browser.openFolder(path).then((error) => {
      if (error) {
        this.setNote(item.id, error);
      }
    });
  }

  apply(item: CatalogItem): void {
    if (this.isBusy()) {
      return;
    }
    void this.applyOne(item.id);
  }

  openApplySelected(): void {
    if (this.isBusy()) {
      return;
    }

    const ids = Object.keys(this.folders()).map((id) => Number(id));
    if (ids.length === 0) {
      return;
    }

    this.applySelectedOpen.set(true);
    this.applySelectedRows.set([]);
    this.applySelectedStatus.set('Loading…');
    this.ipc.request(IPC_MESSAGE.CATALOG_BY_IDS, { kind: 'skins', ids }).then((reply) => {
      if (!this.applySelectedOpen()) {
        return;
      }
      const data = reply.ok ? (reply.payload as CatalogPage | undefined) : undefined;
      this.applySelectedRows.set(
        applySelectedRows(ids, data?.items ?? [], this.crashes.ids('skins')),
      );
      this.applySelectedStatus.set(null);
    });
  }

  closeApplySelected(): void {
    if (this.applySelectedRunning()) {
      return;
    }
    this.applySelectedOpen.set(false);
    this.applySelectedStatus.set(null);
  }

  runApplySelected(ids: number[]): void {
    if (this.isBusy() || ids.length === 0) {
      return;
    }
    void this.applyMany(ids);
  }

  private async applyMany(ids: number[]): Promise<void> {
    this.applySelectedRunning.set(true);
    const names = new Map(this.applySelectedRows().map((row) => [row.id, row.name]));
    const failed: string[] = [];
    let okCount = 0;
    try {
      for (let index = 0; index < ids.length; index++) {
        const id = ids[index];
        this.applySelectedStatus.set(
          `Applying ${index + 1} of ${ids.length}: ${names.get(id) ?? id}`,
        );
        const ok = await this.applyOne(id, false);
        if (ok) {
          okCount += 1;
        } else {
          failed.push(names.get(id) ?? String(id));
        }
      }
      const done = applySelectedDone(okCount, failed);
      this.applySelectedStatus.set(done);
      this.notice.show(done);
      await this.loadout.refresh();
      if (libraryFollowsLoadout(this.libraryFilter())) {
        this.loadLibrary();
      }
      if (failed.length === 0) {
        this.applySelectedOpen.set(false);
      }
    } finally {
      this.applySelectedRunning.set(false);
    }
  }

  private applyOne(id: number, refreshLoadout = true): Promise<boolean> {
    this.applyingId.set(id);
    return this.ipc
      .request(IPC_MESSAGE.SKIN_APPLY, { id })
      .then((reply) => {
        if (!reply.ok) {
          this.setNote(id, reply.error ?? 'Apply failed.');
          return false;
        }
        const result = reply.payload as ApplyAttempt | undefined;
        if (result?.applied) {
          this.setNote(id, result.reason ?? 'Applied.');
          if (refreshLoadout) {
            void this.loadout.refresh().then(() => {
              if (libraryFollowsLoadout(this.libraryFilter())) {
                this.loadLibrary();
              }
            });
          }
          return true;
        }
        this.setNote(id, result?.reason ?? 'Apply did not change any files.');
        return true;
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Apply failed.';
        this.setNote(id, message);
        return false;
      })
      .finally(() => {
        this.applyingId.set(null);
        this.applyActivity.clear('skins', id);
      });
  }

  reset(item: CatalogItem): void {
    void this.resetApplied(item);
  }

  deleteDownload(item: CatalogItem): void {
    if (this.isBusy()) {
      return;
    }
    const choice = confirmDeleteDownload(item.name, this.sizeBytes()[item.id], this.isActive(item.id));
    if (!choice.proceed) {
      return;
    }
    if (choice.alsoReset && this.isActive(item.id)) {
      void this.resetApplied(item).then((ok) => {
        if (ok) {
          this.removeDownloadFolder(item, true);
        }
      });
      return;
    }
    this.removeDownloadFolder(item, false);
  }

  private resetApplied(item: CatalogItem): Promise<boolean> {
    if (this.isBusy() || !this.isActive(item.id)) {
      return Promise.resolve(false);
    }
    this.resettingId.set(item.id);
    return this.ipc
      .request(IPC_MESSAGE.SKIN_RESET, { id: item.id })
      .then((reply) => {
        if (!reply.ok) {
          this.setNote(item.id, reply.error ?? 'Reset failed.');
          return false;
        }
        const result = reply.payload as ApplyAttempt | undefined;
        this.setNote(item.id, result?.reason ?? 'Removed.');
        return this.loadout.refresh().then(() => {
          if (libraryFollowsLoadout(this.libraryFilter())) {
            this.loadLibrary();
          }
          return true;
        });
      })
      .catch((error: unknown) => {
        this.setNote(item.id, error instanceof Error ? error.message : 'Reset failed.');
        return false;
      })
      .finally(() => {
        this.resettingId.set(null);
        this.applyActivity.clear('skins', item.id);
      });
  }

  private removeDownloadFolder(item: CatalogItem, alsoReset: boolean): void {
    this.deletingId.set(item.id);
    this.ipc
      .request(IPC_MESSAGE.DOWNLOADS_DELETE, { kind: 'skins', id: item.id })
      .then((reply) => {
        if (!reply.ok) {
          this.setNote(item.id, reply.error ?? 'Delete failed.');
          return;
        }
        this.folders.update((map) => {
          const { [item.id]: _removed, ...rest } = map;
          return rest;
        });
        this.sizeBytes.update((sizes) => {
          const { [item.id]: _size, ...rest } = sizes;
          return rest;
        });
        this.setNote(
          item.id,
          alsoReset
            ? 'Reset in the game and removed from disk.'
            : this.isActive(item.id)
              ? 'Removed from disk. Still applied in the game.'
              : 'Removed from disk.',
        );
        if (this.isLibrary()) {
          this.loadLibrary();
        }
        this.downloadActivity.notifyInventoryChanged();
      })
      .catch((error: unknown) => {
        this.setNote(item.id, error instanceof Error ? error.message : 'Delete failed.');
      })
      .finally(() => {
        this.deletingId.set(null);
      });
  }

  private leaveOnDisk(): void {
    if (this.libraryFilter() !== 'disk') {
      return;
    }

    this.newDownloads.markSeen(
      'skins',
      Object.keys(this.folders())
        .map((id) => Number(id))
        .filter((id) => this.isNew(id)),
    );
  }

  private setNote(id: number, message: string): void {
    this.cardNote.update((notes) => ({ ...notes, [id]: message }));
    this.notice.show(message);
  }

  private loadTools(): void {
    if (this.toolsLoading()) {
      return;
    }
    this.toolsLoading.set(true);
    this.ipc
      .request(IPC_MESSAGE.SKINS_TOOLS)
      .then((reply) => {
        if (!reply.ok) {
          this.tools.set({
            ready: false,
            javaPath: null,
            jarPath: null,
            error: reply.error ?? 'Could not check Java / ffdec_lib.jar.',
          });
          return;
        }
        this.tools.set((reply.payload as FfdecTools | undefined) ?? null);
      })
      .catch((error: unknown) => {
        this.tools.set({
          ready: false,
          javaPath: null,
          jarPath: null,
          error: error instanceof Error ? error.message : 'Could not check Java / ffdec_lib.jar.',
        });
      })
      .finally(() => {
        this.toolsLoading.set(false);
      });
  }

  private loadLocal(): void {
    this.ipc.request(IPC_MESSAGE.DOWNLOADS_LIST, { kind: 'skins' }).then((reply) => {
      if (!reply.ok) {
        return;
      }
      const data = reply.payload as LocalDownloadList | undefined;
      const next: Record<number, string> = {};
      const sizes: Record<number, number> = {};
      const times: Record<number, string> = {};
      for (const item of data?.items ?? []) {
        next[item.id] = item.folder;
        if (item.sizeBytes !== undefined) {
          sizes[item.id] = item.sizeBytes;
        }
        if (item.downloadedUtc) {
          times[item.id] = item.downloadedUtc;
        }
      }
      this.folders.set(next);
      this.sizeBytes.set(sizes);
      this.downloadedAt.set(times);
      if (this.isLibrary()) {
        this.loadLibrary();
      }
    });
  }

  private loadLibrary(): void {
    const ids = libraryIds(
      this.libraryFilter(),
      Object.keys(this.folders()).map((id) => Number(id)),
      this.loadout.activeSkinIds(),
      this.likes.skinIds(),
    );
    const token = ++this.loadToken;
    this.loading.set(true);
    this.targetsBusy.set(false);
    this.error.set(null);
    if (ids.length === 0) {
      this.items.set([]);
      this.page.set(1);
      this.totalCount.set(0);
      this.totalPages.set(1);
      this.loading.set(false);
      return;
    }

    this.ipc
      .request(IPC_MESSAGE.CATALOG_BY_IDS, { kind: 'skins', ids })
      .then((reply) => {
        if (token !== this.loadToken) {
          return;
        }
        if (!reply.ok) {
          this.error.set(reply.error ?? 'Could not load library.');
          return;
        }
        const data = reply.payload as CatalogPage | undefined;
        const list = data?.items ?? [];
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

  private load(page: number, rememberPage = true): void {
    if (this.isLibrary()) {
      this.loadLibrary();
      return;
    }
    const token = ++this.loadToken;
    this.loading.set(true);
    this.targetsBusy.set(true);
    this.error.set(null);

    this.ipc
      .request(IPC_MESSAGE.CATALOG_SKINS, {
        page,
        query: this.query(),
        sort: this.sort(),
        categoryId: this.legendId(),
        authorId: this.authorFilter()?.id ?? 0,
      })
      .then((reply) => {
        if (token !== this.loadToken) {
          return;
        }
        if (!reply.ok) {
          this.error.set(reply.error ?? 'Could not load skins.');
          this.targetsBusy.set(false);
          return;
        }

        const data = reply.payload as CatalogPage | undefined;
        if (!data) {
          this.error.set('Empty catalog response.');
          this.targetsBusy.set(false);
          return;
        }

        this.items.set(data.items);
        this.page.set(data.page);
        if (rememberPage) {
          this.lastPage.set(data.page);
        }
        this.totalCount.set(data.totalCount);
        this.totalPages.set(this.computeTotalPages(data));
        this.targetsBusy.set(data.items.length > 0);
      })
      .catch((error: unknown) => {
        if (token !== this.loadToken) {
          return;
        }
        this.error.set(error instanceof Error ? error.message : 'Could not load skins.');
        this.targetsBusy.set(false);
      })
      .finally(() => {
        if (token === this.loadToken) {
          this.loading.set(false);
        }
      });
  }

  private computeTotalPages(data: CatalogPage): number {
    if (data.totalCount > 0 && data.pageSize > 0) {
      return Math.max(1, Math.ceil(data.totalCount / data.pageSize));
    }
    return data.complete ? data.page : data.page + 1;
  }
}
