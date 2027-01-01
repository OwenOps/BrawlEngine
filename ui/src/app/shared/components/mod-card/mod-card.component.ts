import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CatalogItem } from '../../../models/catalog.model';
import { LibraryPage } from '../../library/library-page';
import { ThumbSrcPipe } from '../../pipes/thumb-src.pipe';
import { AuthorCreditComponent } from '../author-credit/author-credit.component';
import { IconComponent, IconName } from '../icon/icon.component';

/** One map or skin in the grid. The content goes between the name and the author. */
@Component({
  selector: 'app-mod-card',
  standalone: true,
  imports: [IconComponent, ThumbSrcPipe, AuthorCreditComponent],
  templateUrl: './mod-card.component.html',
  styles: ':host { display: contents; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModCardComponent {
  readonly library = input.required<LibraryPage>();
  readonly mod = input.required<CatalogItem>();
  /** Shown when the mod has no picture. */
  readonly icon = input.required<IconName>();
  readonly pack = input<string | null>(null);
}
