# Fiori KPI Pilot (Angular + TypeScript)

A standalone pilot that runs **in parallel with the legacy FestoDash system**:

> Log in to iTAC to get a session, call `mdcGetKeyPerformanceIndicators`, and display the KPI
> with an SAP Fiori / industrial MES look and feel.

The pilot does **not** modify or depend on the legacy `index.html`, `index.js`, `itac.js`, or PHP files.
It only reuses the same iTAC REST endpoints and payloads.

---

## Project structure

```
fiori-kpi-pilot/
├── angular.json                     # Angular build / dev-server configuration
├── package.json                     # Dependencies (Angular 21)
├── proxy.conf.json                  # Dev proxy: /mes -> iTAC server
├── tsconfig.json
├── tsconfig.app.json
└── src/
    ├── index.html
    ├── main.ts
    ├── styles.scss                  # Fiori Horizon design tokens + shared UI blocks
    └── app/
        ├── app.config.ts
        ├── app.routes.ts            # Route table for the five pages
        ├── app.component.ts         # Shell component
        ├── app.shell.html           # Dark shell bar + left navigation
        ├── app.component.scss
        ├── environments/environment.ts
        ├── core/
        │   ├── models/itac.models.ts     # iTAC request/response contracts
        │   ├── models/stations.ts        # Station list
        │   ├── services/itac.service.v2.ts # iTAC client (login, KPI, serial, work order, custom function)
        │   └── utils/kpi-format.ts       # Shared KPI formatting helpers
        └── features/
            ├── kpi-dashboard/       # Manual-refresh KPI dashboard
            ├── serial-check/        # Serial-number history
            ├── work-order/          # Work-order activation
            └── custom-function/     # Recipe customFunction presets
```

Legacy mapping:

| New code | Legacy reference |
|---|---|
| `ItacService.login()` | `itac.js regloginItac()` |
| `ItacService.getKpi()` | `itac.js mdcGetKeyPerformanceIndicatorsLocal()` |
| `ItacService.getSerialHistory()` | `itac.js trGetSerialNumberHistoryDataItacLocal()` |
| `ItacService.activateWorkOrder()` | `itac.js trActivateWorkOrder()` / `handleActivateWorkOrder()` |
| `ItacService.callCustomFunction()` | `itac.js customFunction()` family |
| `environment.ts` | Hard-coded server/station values in the legacy code |

## Implemented pages

| Route | Page | Legacy reference |
|---|---|---|
| `/dashboard` | KPI Dashboard (manual refresh + ring gauges) | `mdcGetKeyPerformanceIndicatorsLocal` |
| `/serial` | Check Serial Number | `trGetSerialNumberHistoryDataItacLocal` |
| `/workorder` | Activate Work Order | `trActivateWorkOrder` / `handleActivateWorkOrder` |
| `/custom` | Custom Function (Laser / Milling / Dispensing / Printer recipes) | `customFunction` family |

## How to run

```bash
cd D:/dev/FestoDash/FestoDash/fiori-kpi-pilot
npm install --legacy-peer-deps
npm start
```

Then open `http://localhost:4200`.

> The dev server uses `proxy.conf.json` to forward `/mes` to `http://scnt2845:9090`,
> so there is no browser CORS issue and the iTAC host matches the legacy system.

### Fallback: regenerate the skeleton with your local Angular CLI

```bash
cd D:/dev/FestoDash/FestoDash
ng new fiori-kpi-pilot --style=scss --standalone --routing=false --skip-git
```

Then copy `src/` and `proxy.conf.json` from this folder into the newly generated project
and run `npm install && npm start`.

## Verification

1. Open any page; the app logs in to iTAC automatically if no session exists.
2. `/dashboard` calls `mdcGetKeyPerformanceIndicators` and renders the KPI tiles.
3. `/serial`, `/workorder`, and `/custom` call their respective iTAC actions.
4. When iTAC is unreachable, a red error message is shown; the legacy system is not affected.

## Next steps

- [ ] Migrate the remaining legacy custom functions (Manual Booking, trUploadState, Add Label to iTAC).
- [ ] Converge the seven duplicated `itac*.js` files into the single config-driven `ItacService`.
- [ ] Add a backend proxy for SAP/CSV/XML import (the legacy system uses PHP).
- [ ] For XAMPP deployment, configure an Apache reverse proxy for `/mes` or point
      `environment.itacBaseUrl` to the full iTAC URL and confirm CORS.

## Cleanup note

- `src/app/core/services/itac.service.v2.ts` contains the full iTAC client implementation.
- `src/app/core/services/itac.service.ts` is the canonical import path and simply re-exports it.
- `src/app/app.component.html` is a deprecated empty placeholder; the active shell template is `app.shell.html`.
  It can be deleted manually if desired.

## Design system

The UI uses a blue-first design system inspired by the Festo/PUMA reference in `../DSH`.
No external UI framework is required.

- **Primary blue:** `#0091dc` (hover `#007bbb`, active `#00669a`, subtle `#f2fafd`)
- **Neutrals:** slate surfaces (`#f8fafc`, `#ffffff`, `#f1f5f9`, `#e2e8f0`)
- **Text:** `#334155` body, `#1e293b` strong, `#64748b` muted
- **Top bar:** deep blue `#003a58`
- **Navigation:** 90px icon rail with hover tooltips and blue active indicator
- **Typography:** body 14px, labels 12px, card titles 16px, page titles 24px, KPI numbers 40px
- **Forms:** 36px height, 6px radius, `#cbd5e1` border, blue focus ring, 0.2s transition
- **Status:** top-right toasts (success / error / warning / info) plus inline form messages

All tokens and shared component classes live in `src/styles.scss`.


