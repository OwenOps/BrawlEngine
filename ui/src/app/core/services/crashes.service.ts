import { Injectable, computed, inject, signal } from '@angular/core';
import { CrashTag, Crashes } from '../../models/library.model';
import { IPC_MESSAGE } from '../ipc/ipc.constants';
import { IpcService } from '../ipc/ipc.service';
import { ModKind } from '../../models/catalog.model';

@Injectable({ providedIn: 'root' })
export class CrashesService {
  private readonly ipc = inject(IpcService);
  private readonly crashes = signal<Crashes>({ maps: [], sounds: [], skins: [] });

  private readonly idSets = computed(() => ({
    maps: idsOf(this.crashes().maps),
    sounds: idsOf(this.crashes().sounds),
    skins: idsOf(this.crashes().skins),
  }));

  constructor() {
    this.refresh();
  }

  has(kind: ModKind, id: number): boolean {
    return this.ids(kind).has(id);
  }

  note(kind: ModKind, id: number): string | null {
    const tag = this.crashes()[kind].find((row) => row.id === id);
    return tag?.note ?? null;
  }

  ids(kind: ModKind): ReadonlySet<number> {
    return this.idSets()[kind];
  }

  refresh(): Promise<void> {
    return this.ipc.request(IPC_MESSAGE.CRASHES_GET).then((reply) => {
      if (!reply.ok) {
        return;
      }
      this.apply(reply.payload as Crashes | undefined);
    });
  }

  askNote(): string | null | undefined {
    const typed = window.prompt('Why skip Apply? (optional)');
    if (typed === null) {
      return undefined;
    }
    const trimmed = typed.trim();
    return trimmed.length === 0 ? null : trimmed;
  }

  toggle(kind: ModKind, id: number, note?: string | null): Promise<void> {
    return this.ipc.request(IPC_MESSAGE.CRASHES_TOGGLE, { kind, id, note }).then((reply) => {
      if (!reply.ok) {
        return;
      }
      this.apply(reply.payload as Crashes | undefined);
    });
  }

  private apply(payload: Crashes | undefined): void {
    this.crashes.set({
      maps: payload?.maps ?? [],
      sounds: payload?.sounds ?? [],
      skins: payload?.skins ?? [],
    });
  }
}

function idsOf(tags: CrashTag[]): Set<number> {
  return new Set(tags.map((tag) => tag.id));
}
