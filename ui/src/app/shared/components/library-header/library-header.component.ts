import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { LibraryPage } from '../../library/library-page';
import { IconComponent } from '../icon/icon.component';

/** Title, page actions, search, sort and the Show filter. Slots: `headHint`, `banner`, `filter`. */
@Component({
  selector: 'app-library-header',
  standalone: true,
  imports: [DecimalPipe, IconComponent],
  templateUrl: './library-header.component.html',
  styles: ':host { display: contents; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibraryHeaderComponent {
  readonly library = input.required<LibraryPage>();
  readonly heading = input.required<string>();
  /** Plural name in the texts, such as "maps". */
  readonly noun = input.required<string>();
  /** Name of the catalog total, when GameBanana calls it something else. */
  readonly totalNoun = input<string>();
}
