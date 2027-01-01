import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { IPC_MESSAGE } from '../../core/ipc/ipc.constants';
import { LocalDownload } from '../../models/download.model';
import { AuthorCreditComponent } from '../../shared/components/author-credit/author-credit.component';
import { LibraryHeaderComponent } from '../../shared/components/library-header/library-header.component';
import { LibraryResultsComponent } from '../../shared/components/library-results/library-results.component';
import { ModCardComponent } from '../../shared/components/mod-card/mod-card.component';
import { ModDetailsComponent } from '../../shared/components/mod-details/mod-details.component';
import { ModLinesComponent } from '../../shared/components/mod-lines/mod-lines.component';
import { LibraryPage } from '../../shared/library/library-page';

/** Map art. Its own part: how many maps a pack holds, and their names. */
@Component({
  selector: 'app-maps-page',
  standalone: true,
  imports: [LibraryHeaderComponent, LibraryResultsComponent, ModCardComponent, ModDetailsComponent, ModLinesComponent, AuthorCreditComponent],
  templateUrl: './maps-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MapsPageComponent extends LibraryPage {
  private readonly mapCounts = signal<Record<number, number | null>>({});

  constructor() {
    super({
      kind: 'maps',
      catalogMessage: IPC_MESSAGE.CATALOG_MAPS,
      downloadMessage: IPC_MESSAGE.MOD_DOWNLOAD,
      applyMessage: IPC_MESSAGE.MOD_APPLY,
      resetMessage: IPC_MESSAGE.MOD_RESET,
      loadError: 'Could not load maps.',
      downloadedNote: 'Downloaded. You can Apply.',
    });
  }

  /** Null while unknown (not downloaded, or the archive could not be inspected). */
  packLabel(modId: number): string | null {
    const count = this.mapCounts()[modId];
    if (count === undefined || count === null) {
      return null;
    }
    return count > 1 ? `${count} maps` : 'Single map';
  }

  protected override onDiskRead(items: LocalDownload[]): void {
    this.mapCounts.set(Object.fromEntries(items.map((item) => [item.id, item.mapCount ?? null])));
  }
}
