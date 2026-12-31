import { CatalogItem } from '../../models/catalog.model';

/** Queued: Brawlhalla is open, so the host writes the files once it closes. */
export type ApplyOutcome = 'applied' | 'queued' | 'failed';

export interface ApplySelectedRow {
  id: number;
  name: string;
  category: string;
  crash: boolean;
  canApply: boolean;
  skipReason: string | null;
}

export function applySelectedRows(
  ids: number[],
  items: CatalogItem[],
  crashIds: ReadonlySet<number>,
  canApply: (item: CatalogItem | undefined) => { ok: boolean; reason: string | null } = () => ({
    ok: true,
    reason: null,
  }),
): ApplySelectedRow[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return ids.map((id) => {
    const item = byId.get(id);
    const apply = canApply(item);
    return {
      id,
      name: item?.name ?? `Mod ${id}`,
      category: item?.category ?? '',
      crash: crashIds.has(id),
      canApply: apply.ok,
      skipReason: apply.ok ? null : apply.reason,
    };
  });
}

export function defaultApplySelected(rows: ApplySelectedRow[]): Set<number> {
  return new Set(rows.filter((row) => row.canApply && !row.crash).map((row) => row.id));
}

export function applySelectedDone(okCount: number, failedNames: string[], queuedCount = 0): string {
  const parts: string[] = [];
  if (queuedCount > 0) {
    parts.push(`Queued ${queuedCount}. Will apply when Brawlhalla closes.`);
  }
  if (okCount > 0 || queuedCount === 0) {
    parts.push(`Applied ${okCount}.`);
  }
  if (failedNames.length > 0) {
    parts.push(`Failed ${failedNames.length}: ${failedNames.join(', ')}`);
  }
  return parts.join(' ');
}
