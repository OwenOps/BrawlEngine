import { Directive, HostListener, computed, inject, input, signal } from '@angular/core';
import { IPC_MESSAGE } from '../../core/ipc/ipc.constants';
import { ApplyActivityService } from '../../core/services/apply-activity.service';
import { NoticeService } from '../../core/services/notice.service';
import { WaitingService } from '../../core/services/waiting.service';
import { ApplyAttempt } from '../../models/apply.model';
import { CatalogItem, CatalogPage } from '../../models/catalog.model';
import { confirmDeleteDownload } from '../utils/format';
import { AddModMode } from '../utils/gamebanana-id';
import { ApplyOutcome, ApplySelectedRow, applySelectedDone, applySelectedRows } from './apply-selected';
import { LibraryCatalog, LibraryPageConfig } from './library-catalog';

/**
 * What the user can do to a mod on the Maps, Skins and Audio pages: download, add, apply, reset,
 * delete. Each page extends this class and adds only its own part, through the hooks.
 */
@Directive()
export abstract class LibraryPage extends LibraryCatalog {
  /** In the menu over the game: one line per mod (ModLinesComponent). */
  readonly popup = input(false);
  readonly applyActivity = inject(ApplyActivityService);
  readonly waiting = inject(WaitingService);
  private readonly notice = inject(NoticeService);
  readonly downloadingIds = signal<ReadonlySet<number>>(new Set());
  readonly applyingId = signal<number | null>(null);
  readonly resettingId = signal<number | null>(null);
  readonly deletingId = signal<number | null>(null);
  readonly importing = signal(false);
  readonly cardNote = signal<Record<number, string>>({});
  readonly applySelectedOpen = signal(false);
  readonly applySelectedRows = signal<ApplySelectedRow[]>([]);
  readonly applySelectedStatus = signal<string | null>(null);
  readonly applySelectedRunning = signal(false);
  readonly addOpen = signal(false);
  readonly addMode = signal<AddModMode>('zip');
  readonly isBusy = computed(
    () =>
      this.applyingId() !== null ||
      this.resettingId() !== null ||
      this.deletingId() !== null ||
      this.importing() ||
      this.applySelectedRunning() ||
      this.loadout.busy() ||
      this.hasOtherWork(),
  );

  constructor(config: LibraryPageConfig) {
    super(config);
  }

  isDownloading(modId: number): boolean {
    return this.downloadingIds().has(modId);
  }

  downloadLabel(modId: number): string {
    const percent = this.downloadActivity.percentFor(this.kind, modId);
    return percent === null ? 'Downloading…' : `Downloading ${percent}%…`;
  }

  /** Apply or Reset is running on this mod. */
  isWorking(modId: number): boolean {
    return (
      this.applyActivity.isActive(this.kind, modId) ||
      this.applyingId() === modId ||
      this.resettingId() === modId
    );
  }

  workLabel(modId: number): string {
    return this.applyActivity.labelFor(this.kind, modId, this.resettingId() === modId ? 'reset' : 'apply');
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
    this.browser.openDownloads(this.kind);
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
    this.browser.importZip(this.kind, id).then((status) => {
      if (status === 'ok') {
        this.setNote(id, 'Copied from disk. You can Apply.');
        this.newDownloads.forget(this.kind, id);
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
      .request(this.config.downloadMessage, { id })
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
        this.setNote(id, this.config.downloadedNote);
        this.newDownloads.forget(this.kind, id);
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
        this.downloadActivity.clear(this.kind, id);
        this.downloadActivity.notifyInventoryChanged();
      });
  }

  cancelDownload(mod: CatalogItem): void {
    this.downloadActivity.cancel(this.kind, mod.id);
  }

  apply(mod: CatalogItem): void {
    if (this.isBusy()) {
      return;
    }
    void this.applyOne(mod.id, mod.category);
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
    this.ipc.request(IPC_MESSAGE.CATALOG_BY_IDS, { kind: this.kind, ids }).then((reply) => {
      if (!this.applySelectedOpen()) {
        return;
      }
      const data = reply.ok ? (reply.payload as CatalogPage | undefined) : undefined;
      this.applySelectedRows.set(
        applySelectedRows(ids, data?.items ?? [], this.crashes.ids(this.kind)),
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
    const rows = new Map(this.applySelectedRows().map((row) => [row.id, row]));
    const failed: string[] = [];
    let okCount = 0;
    let queuedCount = 0;
    try {
      for (let index = 0; index < ids.length; index++) {
        const id = ids[index];
        this.applySelectedStatus.set(
          `Applying ${index + 1} of ${ids.length}: ${rows.get(id)?.name ?? id}`,
        );
        const outcome = await this.applyOne(id, rows.get(id)?.category ?? '', false);
        if (outcome === 'applied') {
          okCount += 1;
        } else if (outcome === 'queued') {
          queuedCount += 1;
        } else {
          failed.push(rows.get(id)?.name ?? String(id));
        }
      }
      const done = applySelectedDone(okCount, failed, queuedCount);
      this.applySelectedStatus.set(done);
      this.notice.show(done);
      await this.loadout.refresh();
      this.onGameChanged();
      if (failed.length === 0) {
        this.applySelectedOpen.set(false);
      }
    } finally {
      this.applySelectedRunning.set(false);
    }
  }

  private applyOne(modId: number, category: string, refreshLoadout = true): Promise<ApplyOutcome> {
    this.applyingId.set(modId);
    return this.ipc
      .request(this.config.applyMessage, this.applyPayload(modId, category))
      .then((reply): ApplyOutcome => {
        if (!reply.ok) {
          this.setNote(modId, reply.error ?? 'Apply failed.');
          return 'failed';
        }
        const result = reply.payload as ApplyAttempt | undefined;
        if (result?.applied) {
          this.setNote(modId, result.reason ?? 'Applied.');
          if (refreshLoadout) {
            void this.loadout.refresh();
            this.onGameChanged();
          }
          return 'applied';
        }
        // A waiting change shows its own button on the card.
        this.setNote(modId, result?.queued ? '' : (result?.reason ?? 'Apply did not change any files.'));
        return result?.queued ? 'queued' : 'failed';
      })
      .catch((error: unknown): ApplyOutcome => {
        const message = error instanceof Error ? error.message : 'Apply failed.';
        this.setNote(modId, message);
        return 'failed';
      })
      .finally(() => {
        this.applyingId.set(null);
        this.applyActivity.clear(this.kind, modId);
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
      .request(this.config.resetMessage, { id: mod.id })
      .then((reply) => {
        if (!reply.ok) {
          this.setNote(mod.id, reply.error ?? 'Reset failed.');
          return false;
        }
        const result = reply.payload as ApplyAttempt | undefined;
        this.setNote(mod.id, result?.queued ? '' : (result?.reason ?? 'Removed.'));
        return this.loadout.refresh().then(() => {
          this.onGameChanged();
          return !result?.queued;
        });
      })
      .catch((error: unknown) => {
        this.setNote(mod.id, error instanceof Error ? error.message : 'Reset failed.');
        return false;
      })
      .finally(() => {
        this.resettingId.set(null);
        this.applyActivity.clear(this.kind, mod.id);
      });
  }

  private removeDownloadFolder(mod: CatalogItem, alsoReset: boolean): void {
    this.deletingId.set(mod.id);
    this.ipc
      .request(IPC_MESSAGE.DOWNLOADS_DELETE, { kind: this.kind, id: mod.id })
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

  // Hooks: what a page can add. The defaults do nothing.

  /** Work of the page itself that must also block Apply, Reset and delete. */
  protected hasOtherWork(): boolean {
    return false;
  }

  protected applyPayload(id: number, _category: string): Record<string, unknown> {
    return { id };
  }

  /** An apply or a reset ended. */
  protected onGameChanged(): void {}
}
