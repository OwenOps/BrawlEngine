import { ModKind } from './catalog.model';

export interface DownloadedFile {
  name: string;
  path: string;
  bytes: number;
}

export interface DownloadResult {
  modId: number;
  folder: string;
  files: DownloadedFile[];
}

export interface LocalDownload {
  id: number;
  folder: string;
  mapCount?: number | null;
  sizeBytes?: number;
  downloadedUtc?: string | null;
}

export interface MapNamesResult {
  names: string[];
}

export interface LocalDownloadList {
  items: LocalDownload[];
}

export interface DownloadSummary {
  count: number;
  sizeBytes: number;
  folder?: string;
  isDefault?: boolean;
}


/** `mods` is the parent folder (Maps + sounds + skins). */
export type DownloadsFolderKind = ModKind | 'mods';

export interface DownloadProgress {
  kind: ModKind;
  id: number;
  fileName: string;
  fileIndex: number;
  fileCount: number;
  bytesDownloaded: number;
  totalBytes: number;
}
