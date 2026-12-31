import { Injectable, computed, inject, signal } from '@angular/core';
import { ApplyProgress } from '../../models/apply.model';
import { IPC_MESSAGE } from '../ipc/ipc.constants';
import { IpcService } from '../ipc/ipc.service';
import { NoticeService } from './notice.service';
import { ModKind } from '../../models/catalog.model';

/** Live Apply / Reset percent on the card (host push, same idea as downloads). */
@Injectable({ providedIn: 'root' })
export class ApplyActivityService {
  private readonly ipc = inject(IpcService);
  private readonly notice = inject(NoticeService);
  private readonly items = signal<ReadonlyMap<string, ApplyProgress>>(new Map());
  readonly active = computed(() => Array.from(this.items().values()));

  constructor() {
    this.ipc.on(IPC_MESSAGE.APPLY_PROGRESS, (msg) => {
      const progress = msg.payload as ApplyProgress | undefined;
      if (!progress || progress.id <= 0) {
        return;
      }
      this.items.update((map) => {
        const next = new Map(map);
        next.set(key(progress.kind, progress.id), progress);
        return next;
      });
    });
    this.ipc.on(IPC_MESSAGE.APPLY_DONE, () => {
      this.items.set(new Map());
    });
    // Only queued work pushes this: its request was already answered with "Queued".
    this.ipc.on(IPC_MESSAGE.APPLY_FAILED, (msg) => {
      this.notice.show('A queued change failed: ' + (msg.error ?? 'unknown error.'));
    });
  }

  isActive(kind: ModKind, id: number): boolean {
    return this.items().has(key(kind, id));
  }

  percentFor(kind: ModKind, id: number): number | null {
    const progress = this.items().get(key(kind, id));
    if (!progress || progress.total <= 0) {
      return null;
    }

    return Math.min(100, Math.round((progress.done / progress.total) * 100));
  }

  percentLabel(kind: ModKind, id: number): string {
    const percent = this.percentFor(kind, id);
    return percent === null ? '…' : percent + '%';
  }

  labelFor(kind: ModKind, id: number, fallback: 'apply' | 'reset' = 'apply'): string {
    const progress = this.items().get(key(kind, id));
    const percent = this.percentFor(kind, id);
    const verb = progress?.action === 'reset' || fallback === 'reset' ? 'Resetting' : 'Applying';
    const head = progress?.name?.trim();
    if (head) {
      return percent === null || head.includes('%') ? head : head + ' · ' + percent + '%';
    }
    return percent === null ? verb + '…' : verb + ' ' + percent + '%';
  }

  clear(kind: ModKind, id: number): void {
    this.items.update((map) => {
      if (!map.has(key(kind, id))) {
        return map;
      }
      const next = new Map(map);
      next.delete(key(kind, id));
      return next;
    });
  }
}

function key(kind: ModKind, id: number): string {
  return `${kind}:${id}`;
}
