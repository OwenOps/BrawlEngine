import { computed, inject, Injectable, signal } from '@angular/core';
import { ApplyAttempt } from '../../models/apply.model';
import { ModKind } from '../../models/catalog.model';
import { Loadout, NamedConfig, NamedConfigList } from '../../models/loadout.model';
import { IPC_MESSAGE } from '../ipc/ipc.constants';
import { IpcService } from '../ipc/ipc.service';

@Injectable({ providedIn: 'root' })
export class LoadoutService {
  private readonly ipc = inject(IpcService);

  readonly loadout = signal<Loadout>({ maps: [], music: [], skins: [] });
  readonly configs = signal<NamedConfig[]>([]);
  readonly busy = signal(false);
  private readonly activeIdSets = computed(() => ({
    maps: new Set(this.loadout().maps.map((entry) => entry.modId)),
    sounds: new Set(this.loadout().music.map((entry) => entry.modId)),
    skins: new Set(this.loadout().skins.map((entry) => entry.modId)),
  }));

  constructor() {
    this.refresh();
    this.refreshConfigs();
    this.ipc.on(IPC_MESSAGE.APPLY_DONE, () => {
      void this.refresh();
    });
  }

  /** Mods applied in the game now. */
  activeIds(kind: ModKind): ReadonlySet<number> {
    return this.activeIdSets()[kind];
  }

  refresh(): Promise<void> {
    return this.ipc.request(IPC_MESSAGE.LOADOUT_GET).then((reply) => {
      if (!reply.ok) {
        return;
      }

      const payload = reply.payload as Loadout | undefined;
      this.loadout.set({
        maps: payload?.maps ?? [],
        music: payload?.music ?? [],
        skins: payload?.skins ?? [],
      });
    });
  }

  resetAll(deleteDownloads = false): Promise<{ ok: boolean; message: string }> {
    return this.runAction(IPC_MESSAGE.MODS_RESET_ALL, { deleteDownloads });
  }

  rankedSafe(): Promise<{ ok: boolean; message: string }> {
    return this.runAction(IPC_MESSAGE.MODS_RANKED_SAFE);
  }

  reapply(): Promise<{ ok: boolean; message: string }> {
    return this.runAction(IPC_MESSAGE.MODS_REAPPLY);
  }

  refreshConfigs(): Promise<void> {
    return this.ipc.request(IPC_MESSAGE.CONFIGS_LIST).then((reply) => {
      if (!reply.ok) {
        return;
      }

      const payload = reply.payload as NamedConfigList | undefined;
      this.configs.set(payload?.configs ?? []);
    });
  }

  saveCurrent(name: string): Promise<{ ok: boolean; message: string }> {
    this.busy.set(true);
    return this.ipc
      .request(IPC_MESSAGE.CONFIGS_SAVE, { name })
      .then((reply) => {
        const message = reply.ok ? 'Saved.' : (reply.error ?? 'Save failed.');
        return this.refreshConfigs().then(() => ({ ok: reply.ok === true, message }));
      })
      .finally(() => {
        this.busy.set(false);
      });
  }

  loadConfig(id: string): Promise<{ ok: boolean; message: string }> {
    return this.runAction(IPC_MESSAGE.CONFIGS_LOAD, { id });
  }

  deleteConfig(id: string): Promise<{ ok: boolean; message: string }> {
    this.busy.set(true);
    return this.ipc
      .request(IPC_MESSAGE.CONFIGS_DELETE, { id })
      .then((reply) => {
        const message = reply.ok ? 'Deleted.' : (reply.error ?? 'Delete failed.');
        return this.refreshConfigs().then(() => ({ ok: reply.ok === true, message }));
      })
      .finally(() => {
        this.busy.set(false);
      });
  }

  private runAction(
    type: string,
    payload?: unknown,
  ): Promise<{ ok: boolean; message: string }> {
    this.busy.set(true);
    return this.ipc
      .request(type, payload)
      .then((reply) => {
        const result = reply.payload as ApplyAttempt | undefined;
        const message = reply.ok
          ? (result?.reason ?? 'Done.')
          : (reply.error ?? 'Request failed.');
        return this.refresh().then(() => ({ ok: reply.ok === true, message }));
      })
      .finally(() => {
        this.busy.set(false);
      });
  }
}
