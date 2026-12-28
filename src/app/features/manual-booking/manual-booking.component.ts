import { Component, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';

interface ApiOption {
  id: string;
  label: string;
  route: string;
}

/**
 * Shared shell for the Manual Booking section.
 *
 * Owns the page header and the API picker; each iTAC action lives in its own
 * child page (one route per action) because the actions differ structurally —
 * some write, some only read; some need a State, some need a single serial.
 * The picker navigates between child routes, so the left rail keeps a single
 * "Manual Booking" entry and the URL stays deep-linkable / refresh-safe.
 */
@Component({
  selector: 'app-manual-booking',
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: './manual-booking.component.html',
  styleUrl: './manual-booking.component.scss'
})
export class ManualBookingComponent {
  private readonly router = inject(Router);

  readonly apiOptions: ApiOption[] = [
    { id: 'upload-state', label: 'trUploadState', route: '/manual-booking/upload-state' },
    { id: 'check-state', label: 'trCheckSerialNumberState', route: '/manual-booking/check-state' },
    {
      id: 'serial-by-ref',
      label: 'trGetSerialNumberBySerialNumberRef',
      route: '/manual-booking/serial-by-ref'
    },
    {
      id: 'assign-merge-upload-state',
      label: 'trAssignSerialNumberMergeAndUploadState',
      route: '/manual-booking/assign-merge-upload-state'
    }
  ];

  /** Which child page is active — used only to mark the <option> as selected. */
  get activeRoute(): string {
    const url = this.router.url;
    const match = this.apiOptions.find((option) => url.startsWith(option.route));
    return match?.route ?? this.apiOptions[0].route;
  }

  onApiChange(route: string): void {
    // Keep ?plant= intact across the switch (same rule as the rail links).
    this.router.navigate([route], { queryParamsHandling: 'preserve' });
  }
}
