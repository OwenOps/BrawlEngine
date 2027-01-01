import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { IPC_MESSAGE } from '../../../core/ipc/ipc.constants';
import { IpcService } from '../../../core/ipc/ipc.service';
import { CatalogItem, ModDetails } from '../../../models/catalog.model';
import { LibraryPage } from '../../library/library-page';
import { ThumbSrcPipe } from '../../pipes/thumb-src.pipe';

/** What the mod looks or sounds like: every picture, the sound sample, the author's text, the maps it replaces. */
@Component({
  selector: 'app-mod-details',
  imports: [ThumbSrcPipe],
  templateUrl: './mod-details.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModDetailsComponent {
  private readonly ipc = inject(IpcService);
  readonly library = input.required<LibraryPage>();
  readonly mod = input.required<CatalogItem>();
  /** Null while GameBanana answers. */
  readonly details = signal<ModDetails | null>(null);
  readonly hidden = computed(() => !!this.mod().nsfw && !this.library().nsfw.show());
  /** The saved picture shows at once, and stays when there is no other. */
  readonly images = computed(() => {
    const found = this.details()?.images ?? [];
    const saved = this.mod().thumbnailUrl;
    return found.length > 0 ? found : saved ? [saved] : [];
  });
  readonly text = computed(() => this.details()?.text || this.mod().description || '');

  constructor() {
    effect((onCleanup) => {
      const { id } = this.mod();
      let current = true;
      onCleanup(() => (current = false));
      this.details.set(null);
      const nothing: ModDetails = { images: [], text: '', audioUrl: null, maps: [], online: false };
      this.ipc
        .request(IPC_MESSAGE.MOD_DETAILS, { kind: this.library().kind, id })
        .then((reply) => (reply.ok && reply.payload ? (reply.payload as ModDetails) : nothing))
        .catch(() => nothing)
        .then((details) => {
          if (current) {
            this.details.set(details);
          }
        });
    });
  }
}
