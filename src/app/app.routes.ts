import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { Observable, of } from 'rxjs';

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
  { path: 'dashboard', loadComponent: () => import('./features/kpi-dashboard/kpi-dashboard.component').then(m => m.KpiDashboardComponent) },
  { path: 'serial', loadComponent: () => import('./features/serial-check/serial-check.component').then(m => m.SerialCheckComponent) },
  // Panel Info is its OWN page (its own URL), not a card appended under the
  // Execute tables: "Execute" and "Panel Info" open two different pages and
  // the two toolbar buttons jump between them. Both routes map to the same
  // component, which reads its route config once to render exactly one of
  // the two views (Angular recreates the instance on every cross-page jump,
  // so the view cannot leak into the other page).
  { path: 'serial/panel', loadComponent: () => import('./features/serial-check/serial-check.component').then(m => m.SerialCheckComponent) },
  { path: 'workorder', loadComponent: () => import('./features/work-order/work-order.component').then(m => m.WorkOrderComponent) },
  { path: 'custom', loadComponent: () => import('./features/custom-function/custom-function.component').then(m => m.CustomFunctionComponent) },
  // Merge Client is a TEST-only MPA flow. Its own top-level page (not a child
  // of Manual Booking): one form → one Execute → one per-step result table.
  { path: 'merge-client', loadComponent: () => import('./features/merge-client/merge-client.component').then(m => m.MergeClientComponent) },
  // Manual Booking is a small section with its own shared shell (API picker)
  // and child pages — one page per iTAC action. The shell owns the top-level
  // header/warning and renders a picker above <router-outlet>, so switching
  // actions keeps one entry in the left rail.
  {
    path: 'manual-booking',
    loadComponent: () => import('./features/manual-booking/manual-booking.component').then(m => m.ManualBookingComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'upload-state' },
      { path: 'upload-state', loadComponent: () => import('./features/manual-booking/upload-state.component').then(m => m.UploadStateComponent) },
      { path: 'check-state', loadComponent: () => import('./features/manual-booking/check-state.component').then(m => m.CheckStateComponent) },
      { path: 'serial-by-ref', loadComponent: () => import('./features/manual-booking/serial-by-ref.component').then(m => m.SerialByRefComponent) },
      { path: 'assign-merge-upload-state', loadComponent: () => import('./features/manual-booking/assign-merge-upload-state.component').then(m => m.AssignMergeUploadStateComponent) }
    ]
  },
  { path: '**', canActivate: [redirectPreservingQuery], children: [] }
];
