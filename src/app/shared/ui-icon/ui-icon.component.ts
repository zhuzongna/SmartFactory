import { Component, Input } from '@angular/core';

export type IconName = 'dashboard' | 'serial' | 'workorder' | 'custom' | 'manual' | 'merge';

/** Minimal line-icon set (24x24, stroke = currentColor). */
@Component({
  selector: 'app-ui-icon',
  standalone: true,
  template: `
    <svg
      class="ui-icon"
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path [attr.d]="paths[name]" />
    </svg>
  `,
  styles: ['.ui-icon { display: block; }']
})
export class UiIconComponent {
  @Input({ required: true }) name!: IconName;

  readonly paths: Record<IconName, string> = {
    dashboard: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
    serial: 'M5 6v12M8 6v12M11 6v8M14 6v12M17 6v12M20 6v8',
    workorder: 'M9 4h6v2H9zM7 4H5v16h14V4h-2M9 12l2 2 4-4',
    custom: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0',
    // Manual Booking — a clipboard with a pencil: this page WRITES state,
    // unlike the read-only dashboards; the glyph is a quiet warning.
    manual: 'M9 4h6v2H9zM7 4H5v16h14V4h-2M9 12h6M9 16h4',
    // Merge Client — two PCB streams converging into one product label:
    // two lines meet at a node, then a single arrow points right.
    merge: 'M4 7h5l3 5M4 17h5l3-5M15 12h5M17 9l3 3-3 3'
  };
}
