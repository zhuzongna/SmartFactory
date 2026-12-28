import { Component, inject } from '@angular/core';
import { ToastService } from '../../core/ui/toast.service';

/** Renders the global toast stack in the top-right corner. */
@Component({
  selector: 'app-ui-toast',
  standalone: true,
  templateUrl: './ui-toast.component.html'
})
export class UiToastComponent {
  readonly toastService = inject(ToastService);
}
