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

}
