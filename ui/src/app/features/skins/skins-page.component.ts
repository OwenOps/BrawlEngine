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

  private withTargets(list: CatalogItem[]): CatalogItem[] {
    return list.map((item) => {
      const extra = this.targetsById.get(item.id);
      return extra
        ? { ...item, skinTarget: extra.skinTarget, description: extra.description ?? item.description }
        : item;
    });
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
}
