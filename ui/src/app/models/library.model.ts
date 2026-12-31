/** Mods the user liked, by catalog. */
export interface Likes {
  maps: number[];
  sounds: number[];
  skins: number[];
}

export interface CrashTag {
  id: number;
  note: string | null;
}

/** Mods the user marked as crashing the game, by catalog. */
export interface Crashes {
  maps: CrashTag[];
  sounds: CrashTag[];
  skins: CrashTag[];
}
