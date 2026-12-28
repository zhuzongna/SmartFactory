import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { Observable, of } from 'rxjs';
import { KpiDashboardComponent } from './features/kpi-dashboard/kpi-dashboard.component';
import { SerialCheckComponent } from './features/serial-check/serial-check.component';
import { WorkOrderComponent } from './features/work-order/work-order.component';
import { CustomFunctionComponent } from './features/custom-function/custom-function.component';
import { ManualBookingComponent } from './features/manual-booking/manual-booking.component';
import { UploadStateComponent } from './features/manual-booking/upload-state.component';
import { CheckStateComponent } from './features/manual-booking/check-state.component';
import { SerialByRefComponent } from './features/manual-booking/serial-by-ref.component';
import { AssignMergeUploadStateComponent } from './features/manual-booking/assign-merge-upload-state.component';
import { MergeClientComponent } from './features/merge-client/merge-client.component';

/**
 * Redirects to `dashboard` while KEEPING the query string.
 *
 * Why not `redirectTo: 'dashboard'`: Angular's `redirectTo` builds a fresh URL
 * from the destination path alone, so `/SmartFactoryNetwork/?plant=0530` would
 * become `/dashboard` and the plant would silently revert to the default. The
 * integration tool's deep link is exactly that bare URL, so this is the common
 * case, not an edge case.
 *
 * Implemented as a guard rather than a component because a guard runs BEFORE
 * the route is activated — no placeholder page is ever painted, and the browser
 * history does not gain a second entry (`replaceUrl`).
 *
 * Why the query string is read from `location.search` and NOT from
 * `route.snapshot.queryParams`: on a guard for a path-less route the snapshot's
 * query parameters are still EMPTY at the moment the guard runs — the params
 * are merged onto the activated route only after guards resolve. Reading the
 * snapshot here silently produced `?plant` → gone, i.e. every deep link from
 * the integration tool landed on Jinan. `location.search` is what the address
 * bar actually holds, and it is correct even before the router boots.
 *
 * The signature is `Observable<boolean>` on purpose: returning the promise from
 * `navigate()` directly would make the router treat it as the guard's verdict,
 * and it resolves to `true` only AFTER the redirect has already happened — the
 * navigation that is being guarded would then be allowed to continue as well.
 * Here we must say "no" to THIS navigation, because a different one was started.
 */
const redirectPreservingQuery = (): Observable<boolean> => {
  const router = inject(Router);

  const queryParams: Record<string, string> = {};
  new URLSearchParams(window.location.search).forEach((value, key) => {
    queryParams[key] = value;
  });

  router.navigate(['dashboard'], { queryParams, replaceUrl: true });

  return of(false);
};

export const routes: Routes = [
  // Root and wildcard both go through the query-preserving redirect. They are
  // the only entries that must stay exhaustive — a deep link arriving at `/`
  // with `?plant=` is the normal case, not a fallback.
  { path: '', pathMatch: 'full', canActivate: [redirectPreservingQuery], children: [] },
  { path: 'dashboard', component: KpiDashboardComponent },
  { path: 'serial', component: SerialCheckComponent },
  // Panel Info is its OWN page (its own URL), not a card appended under the
  // Execute tables: "Execute" and "Panel Info" open two different pages and
  // the two toolbar buttons jump between them. Both routes map to the same
  // component, which reads its route config once to render exactly one of
  // the two views (Angular recreates the instance on every cross-page jump,
  // so the view cannot leak into the other page).
  { path: 'serial/panel', component: SerialCheckComponent },
  { path: 'workorder', component: WorkOrderComponent },
  { path: 'custom', component: CustomFunctionComponent },
  // Merge Client is a TEST-only MPA flow. Its own top-level page (not a child
  // of Manual Booking): one form → one Execute → one per-step result table.
  { path: 'merge-client', component: MergeClientComponent },
  // Manual Booking is a small section with its own shared shell (API picker)
  // and child pages — one page per iTAC action. The shell owns the top-level
  // header/warning and renders a picker above <router-outlet>, so switching
  // actions keeps one entry in the left rail.
  {
    path: 'manual-booking',
    component: ManualBookingComponent,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'upload-state' },
      { path: 'upload-state', component: UploadStateComponent },
      { path: 'check-state', component: CheckStateComponent },
      { path: 'serial-by-ref', component: SerialByRefComponent },
      { path: 'assign-merge-upload-state', component: AssignMergeUploadStateComponent }
    ]
  },
  { path: '**', canActivate: [redirectPreservingQuery], children: [] }
];
