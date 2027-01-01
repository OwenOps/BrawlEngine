import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { LibraryPage } from '../../library/library-page';
import { AddModDialogComponent } from '../add-mod-dialog/add-mod-dialog.component';
import { ApplySelectedDialogComponent } from '../apply-selected-dialog/apply-selected-dialog.component';

/** Error, loading and empty states around the cards (the content), then the pager and the two dialogs. */
@Component({
  selector: 'app-library-results',
  standalone: true,
  imports: [DecimalPipe, ApplySelectedDialogComponent, AddModDialogComponent],
  templateUrl: './library-results.component.html',
  styles: ':host { display: contents; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibraryResultsComponent {
  readonly library = input.required<LibraryPage>();
  readonly heading = input.required<string>();
  readonly noun = input.required<string>();
  readonly singular = input.required<string>();
  readonly likeHint = input('Heart a card to save it here.');
  readonly emptyText = input.required<string>();
}
