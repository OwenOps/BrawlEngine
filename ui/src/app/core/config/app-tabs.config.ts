import { IconName } from '../../shared/components/icon/icon.component';

export type AppTabId = 'maps' | 'musics' | 'skins' | 'stats';

export interface AppTabDef {
  id: AppTabId;
  label: string;
  icon: IconName;
}

/** Visited pages stay mounted in app.component.html ([hidden] toggling) so filters survive tab switches. */
export const APP_TABS: ReadonlyArray<AppTabDef> = [
  { id: 'maps', label: 'Maps', icon: 'map' },
  { id: 'skins', label: 'Skins', icon: 'swords' },
  { id: 'stats', label: 'Stats', icon: 'user-search' },
  { id: 'musics', label: 'Audio', icon: 'volume-2' },
];
