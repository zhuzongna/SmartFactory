import { Component, OnInit, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { UiIconComponent } from './shared/ui-icon/ui-icon.component';
import type { IconName } from './shared/ui-icon/ui-icon.component';
import { UiToastComponent } from './shared/ui-toast/ui-toast.component';
import { PlantContextService } from './core/services/plant-context.service';

interface NavItem {
  id: string;
  route: string;
  icon: IconName;
  label: string;
  /**
   * false → the item stays highlighted on SUB-pages too (/serial also lights
   * up while on /serial/panel). Omitted (default) keeps the item exact.
   */
  exact?: boolean;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, UiIconComponent, UiToastComponent],
  templateUrl: './app.shell.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
  /**
   * Read by the template, so it must be public — `private` compiles in TS but
   * the Angular template checker rejects it (TS2341).
   */
  readonly plantContext = inject(PlantContextService);

  /**
   * Navigation rail items.
   *
   * Labels are kept SHORT on purpose: the rail gives a label ~118px of usable
   * width at 14px, so "Check Serial Number" / "Activate Work Order" used to
   * wrap to two lines while the others stayed on one — which made the five
   * items sit at inconsistent heights. These fit on a single line each.
   */
  navItems: NavItem[] = [
    { id: 'dashboard', route: '/dashboard', icon: 'dashboard', label: 'KPI Dashboard' },
    { id: 'serial', route: '/serial', icon: 'serial', label: 'Serial Check', exact: false },
    { id: 'workorder', route: '/workorder', icon: 'workorder', label: 'Work Order' },
    { id: 'custom', route: '/custom', icon: 'custom', label: 'Custom Function' },
    // Manual Booking has child pages (/manual-booking/upload-state etc.).
    // exact:false keeps the rail item active on every child page.
    { id: 'manual', route: '/manual-booking', icon: 'manual', label: 'Manual Booking', exact: false },
    // Merge Client — the MPA merge HMI (TEST iTAC only). Added below Manual
    // Booking so writes stay grouped together in the rail.
    { id: 'merge', route: '/merge-client', icon: 'merge', label: 'Merge Client' },
  ];

  ngOnInit(): void {
    // The plant lives in the query string, so it belongs to the shell (every
    // page below it shows the same site), not to one feature component.
    this.plantContext.startTracking();
  }

  /**
   * Keeps `?plant=` on every rail link.
   *
   * Without this, clicking "Serial Check" navigates to a bare `/serial` and the
   * plant is silently dropped — the next page would read the DEFAULT site while
   * the top bar had shown another. The rule is: the shell carries the plant.
   *
   * The value is read from the address bar FIRST, and only falls back to the
   * tracked signal. This covers the case where the user edits `?plant=0480`
   * directly in the address bar but does not press Enter: no navigation fires,
   * the signal still holds the OLD plant, and using it here would silently
   * overwrite the user's just-typed value. The address bar is the user's latest
   * intent, so it wins.
   */
  get plantQueryParams(): Record<string, string> {
    const fromUrl = new URLSearchParams(window.location.search).get('plant');
    return { plant: fromUrl ?? this.plantContext.plant().id };
  }
}
