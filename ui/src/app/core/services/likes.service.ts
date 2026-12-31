import { Injectable, computed, inject, signal } from '@angular/core';
import { CatalogItem, ModKind } from '../../models/catalog.model';
import { Likes } from '../../models/library.model';
import { IPC_MESSAGE } from '../ipc/ipc.constants';
import { IpcService } from '../ipc/ipc.service';

@Injectable({ providedIn: 'root' })
export class LikesService {
  private readonly ipc = inject(IpcService);
  private readonly likes = signal<Likes>({ maps: [], sounds: [], skins: [] });

  private readonly idSets = computed(() => ({
    maps: new Set(this.likes().maps),
    sounds: new Set(this.likes().sounds),
    skins: new Set(this.likes().skins),
  }));

  constructor() {
    this.refresh();
  }

  has(kind: ModKind, id: number): boolean {
    return this.ids(kind).has(id);
  }

  ids(kind: ModKind): ReadonlySet<number> {
    return this.idSets()[kind];
  }

  refresh(): Promise<void> {
    return this.ipc.request(IPC_MESSAGE.LIKES_GET).then((reply) => {
      if (!reply.ok) {
        return;
      }
      this.apply(reply.payload as Likes | undefined);
    });
  }

  toggle(kind: ModKind, item: CatalogItem): Promise<void> {
    return this.ipc
      .request(IPC_MESSAGE.LIKES_TOGGLE, { kind, id: item.id, item })
      .then((reply) => {
        if (!reply.ok) {
          return;
        }
        this.apply(reply.payload as Likes | undefined);
      });
  }

  private apply(payload: Likes | undefined): void {
    this.likes.set({
      maps: payload?.maps ?? [],
      sounds: payload?.sounds ?? [],
      skins: payload?.skins ?? [],
    });
  }
}
