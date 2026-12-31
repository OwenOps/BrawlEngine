import { ModKind } from './catalog.model';

export interface ApplyAttempt {
  applied: boolean;
  reason: string | null;
  queued?: boolean;
}

/** Host ApplyProgress.CustomReplaceId — custom audio replace, not a catalog mod. */
export const CUSTOM_AUDIO_PROGRESS_ID = 2147483647;

export interface ApplyProgress {
  kind: ModKind;
  id: number;
  action: 'apply' | 'reset';
  done: number;
  total: number;
  name?: string | null;
}

export interface FfdecTools {
  ready: boolean;
  javaPath: string | null;
  jarPath: string | null;
  error: string | null;
}
