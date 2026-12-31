import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CatalogItem } from '../../../models/catalog.model';
import { IconComponent } from '../icon/icon.component';
import { formatCount } from '../../utils/format';

@Component({
  selector: 'app-author-credit',
  standalone: true,
  imports: [IconComponent],
  templateUrl: './author-credit.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthorCreditComponent {
  readonly item = input.required<CatalogItem>();
  readonly showCategory = input(false);
  readonly profile = output<string>();
  readonly more = output<CatalogItem>();
  readonly formatCount = formatCount;

  openProfile(): void {
    const url = this.item().authorUrl?.trim();
    if (url) {
      this.profile.emit(url);
    }
  }

  openMore(): void {
    this.more.emit(this.item());
  }
}
