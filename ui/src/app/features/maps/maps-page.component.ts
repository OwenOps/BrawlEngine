import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { IPC_MESSAGE } from '../../core/ipc/ipc.constants';
import { LocalDownload } from '../../models/download.model';
import { AuthorCreditComponent } from '../../shared/components/author-credit/author-credit.component';
import { LibraryHeaderComponent } from '../../shared/components/library-header/library-header.component';
import { LibraryResultsComponent } from '../../shared/components/library-results/library-results.component';
import { ModCardComponent } from '../../shared/components/mod-card/mod-card.component';
import { ModDetailsComponent } from '../../shared/components/mod-details/mod-details.component';
import { ModLinesComponent } from '../../shared/components/mod-lines/mod-lines.component';
import { LibraryPage } from '../../shared/library/library-page';

@Component({
  selector: 'app-maps-page',
  standalone: true,
  imports: [LibraryHeaderComponent, LibraryResultsComponent, ModCardComponent, ModDetailsComponent, ModLinesComponent, AuthorCreditComponent],
  templateUrl: './maps-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
  private readonly mapCounts = signal<Record<number, number | null>>({});

  constructor() {
    super({
      kind: 'maps',
      catalogMessage: IPC_MESSAGE.CATALOG_MAPS,
      downloadMessage: IPC_MESSAGE.MOD_DOWNLOAD,
      applyMessage: IPC_MESSAGE.MOD_APPLY,
      resetMessage: IPC_MESSAGE.MOD_RESET,
      loadError: 'Could not load maps.',
      downloadedNote: 'Downloaded. You can Apply.',
    });
  isDownloading(modId: number): boolean {
    return this.downloadingIds().has(modId);
  }

  downloadLabel(modId: number): string {
    const percent = this.downloadPercent(modId);
    return percent === null ? 'Downloading…' : `Downloading ${percent}%…`;
  }

  /** Null while unknown (not downloaded, or the archive could not be inspected). */
  packLabel(modId: number): string | null {
    const count = this.mapCounts()[modId];
    if (count === undefined || count === null) {
      return null;
    }
    return count > 1 ? `${count} maps` : 'Single map';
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

  openDownloadsFolder(): void {
    this.browser.openDownloads('maps');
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
    this.browser.importZip('maps', id).then((status) => {
      if (status === 'ok') {
        this.setNote(id, 'Copied from disk. You can Apply.');
        this.newDownloads.forget('maps', id);
        this.loadLocal();
        this.downloadActivity.notifyInventoryChanged();
      } else if (status === 'fail') {
        this.setNote(id, 'Could not copy those files.');
      }
    }).finally(() => this.importing.set(false));
  }

  openFolder(mod: CatalogItem): void {
    const path = this.folders()[mod.id];
    if (!path) {
      return;
    }
    void this.browser.openFolder(path).then((error) => {
      if (error) {
        this.setNote(mod.id, error);
      }
    });
  }

  download(mod: CatalogItem): void {
    this.startDownload(mod.id);
  }

  private startDownload(id: number): void {
    if (this.isDownloading(id)) {
      return;
    }
    this.downloadingIds.update((ids) => new Set(ids).add(id));

    this.ipc
      .request(IPC_MESSAGE.MOD_DOWNLOAD, { id })
      .then((reply) => {
        if (!reply.ok) {
          this.setNote(id, reply.error ?? 'Download failed.');
          this.downloadedIds.update((ids) => {
            const next = new Set(ids);
            next.delete(id);
            return next;
          });
          this.loadLocal();
          return;
        }
        this.downloadedIds.update((ids) => new Set(ids).add(id));
        this.setNote(id, 'Downloaded. You can Apply.');
        this.newDownloads.forget('maps', id);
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
        this.downloadActivity.clear('maps', id);
        this.downloadActivity.notifyInventoryChanged();
      });
  }

  cancelDownload(mod: CatalogItem): void {
    this.downloadActivity.cancel('maps', mod.id);
  }

  apply(mod: CatalogItem): void {
    if (this.isBusy()) {
      return;
    }
    void this.applyOne(mod.id);
  }

  openApplySelected(): void {
    if (this.isBusy()) {
      return;
    }

    const ids = [...this.downloadedIds()];
    if (ids.length === 0) {
      return;
    }

    this.applySelectedOpen.set(true);
    this.applySelectedRows.set([]);
    this.applySelectedStatus.set('Loading…');
    this.ipc.request(IPC_MESSAGE.CATALOG_BY_IDS, { kind: 'maps', ids }).then((reply) => {
      if (!this.applySelectedOpen()) {
        return;
      }
      const data = reply.ok ? (reply.payload as CatalogPage | undefined) : undefined;
      this.applySelectedRows.set(
        applySelectedRows(ids, data?.items ?? [], this.crashes.ids('maps')),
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

  private applyOne(modId: number, refreshLoadout = true): Promise<boolean> {
    this.applyingId.set(modId);
    return this.ipc
      .request(IPC_MESSAGE.MOD_APPLY, { id: modId })
      .then((reply) => {
        if (!reply.ok) {
          this.setNote(modId, reply.error ?? 'Apply failed.');
          return false;
        }
        const result = reply.payload as ApplyAttempt | undefined;
        if (result?.applied) {
          this.setNote(modId, result.reason ?? 'Applied.');
          if (refreshLoadout) {
            void this.loadout.refresh().then(() => {
              if (libraryFollowsLoadout(this.libraryFilter())) {
                this.loadLibrary();
              }
            });
          }
          return true;
        }
        this.setNote(modId, result?.reason ?? 'Apply did not change any files.');
        return true;
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Apply failed.';
        this.setNote(modId, message);
        return false;
      })
      .finally(() => {
        this.applyingId.set(null);
        this.applyActivity.clear('maps', modId);
      });
  }

  reset(mod: CatalogItem): void {
    void this.resetApplied(mod);
  }

  /** Frees disk space. If the mod is applied, a second confirm can also Reset it in the game. */
  deleteDownload(mod: CatalogItem): void {
    if (this.isBusy()) {
      return;
    }
    const choice = confirmDeleteDownload(mod.name, this.sizeBytes()[mod.id], this.isActive(mod.id));
    if (!choice.proceed) {
      return;
    }
    if (choice.alsoReset && this.isActive(mod.id)) {
      void this.resetApplied(mod).then((ok) => {
        if (ok) {
          this.removeDownloadFolder(mod, true);
        }
      });
      return;
    }
    this.removeDownloadFolder(mod, false);
  }

  private resetApplied(mod: CatalogItem): Promise<boolean> {
    if (this.isBusy() || !this.isActive(mod.id)) {
      return Promise.resolve(false);
    }
    this.resettingId.set(mod.id);
    return this.ipc
      .request(IPC_MESSAGE.MOD_RESET, { id: mod.id })
      .then((reply) => {
        if (!reply.ok) {
          this.setNote(mod.id, reply.error ?? 'Reset failed.');
          return false;
        }
        const result = reply.payload as ApplyAttempt | undefined;
        this.setNote(mod.id, result?.reason ?? 'Removed.');
        return this.loadout.refresh().then(() => {
          if (libraryFollowsLoadout(this.libraryFilter())) {
            this.loadLibrary();
          }
          return true;
        });
      })
      .catch((error: unknown) => {
        this.setNote(mod.id, error instanceof Error ? error.message : 'Reset failed.');
        return false;
      })
      .finally(() => {
        this.resettingId.set(null);
        this.applyActivity.clear('maps', mod.id);
      });
  }

  private removeDownloadFolder(mod: CatalogItem, alsoReset: boolean): void {
    this.deletingId.set(mod.id);
    this.ipc
      .request(IPC_MESSAGE.DOWNLOADS_DELETE, { kind: 'maps', id: mod.id })
      .then((reply) => {
        if (!reply.ok) {
          this.setNote(mod.id, reply.error ?? 'Delete failed.');
          return;
        }
        this.downloadedIds.update((ids) => {
          const next = new Set(ids);
          next.delete(mod.id);
          return next;
        });
        this.folders.update((map) => {
          const { [mod.id]: _folder, ...rest } = map;
          return rest;
        });
        this.mapCounts.update((counts) => {
          const { [mod.id]: _removed, ...rest } = counts;
          return rest;
        });
        this.sizeBytes.update((sizes) => {
          const { [mod.id]: _size, ...rest } = sizes;
          return rest;
        });
        this.setNote(
          mod.id,
          alsoReset
            ? 'Reset in the game and removed from disk.'
            : this.isActive(mod.id)
              ? 'Removed from disk. Still applied in the game.'
              : 'Removed from disk.',
        );
        if (this.isLibrary()) {
          this.loadLibrary();
        }
        this.downloadActivity.notifyInventoryChanged();
      })
      .catch((error: unknown) => {
        this.setNote(mod.id, error instanceof Error ? error.message : 'Delete failed.');
      })
      .finally(() => {
        this.deletingId.set(null);
      });
  }

  private setNote(modId: number, message: string): void {
    this.cardNote.update((notes) => ({ ...notes, [modId]: message }));
    this.notice.show(message);
  }

  }
}
