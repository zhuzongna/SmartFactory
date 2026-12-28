/** Station list: mapped from the legacy itac.js mdcGetKeyPerformanceIndicatorsLocal(). */
export interface Station {
  label: string;
  number: string;
}

/**
 * Global station list (KPI Dashboard, work-order pages).
 * Labels come straight from the legacy 0530 dropdown, so they do NOT always
 * match the iTAC station description — e.g. 048001400001 is "Line 4" here but
 * "ASM Pick&Place Machines 1 Line 1" in iTAC.
 */
export const STATIONS: Station[] = [
  { label: 'Line 1', number: '048001100001' },
  { label: 'Line 2', number: '048001200001' },
  { label: 'Line 3', number: '048001300001' },
  { label: 'Line 4', number: '048001400001' },
  { label: 'Line 5', number: '048001400002' },
  { label: 'Line 6', number: '048001500001' },
  { label: 'Line 7', number: '048001600001' },
  { label: 'ICT 1', number: '048001800001' },
  { label: 'ICT 2', number: '048001800002' }
];

/**
 * A station shown on the KPI Dashboard, plus optionally the station whose
 * live CONDITION_DESC is displayed in the card header.
 *
 * The two are NOT always the same machine: for the AOI line KPIs come from
 * 048001600001 while the machine-state text comes from 048001500001. Keeping
 * the pair in one record means the odd mapping is documented once instead of
 * being buried in the component.
 *
 * `conditionStationNumber` may be omitted (ICT 1): that station has no state
 * feed, so its card simply shows no machine-state line instead of querying a
 * number that would answer nothing.
 */
export interface DashboardStation extends Station {
  conditionStationNumber?: string;
}

/**
 * A labelled group of stations shown as one dashboard wall.
 *
 * Several groups on one plant (Sofia: AOI | ICT) get a segmented switcher and
 * one wall at a time — 19 cards on one screen is not a wall board. A plant
 * with a single group (Jinan) renders one plain wall with no switcher.
 */
export interface StationGroup {
  /** Stable key ('aoi', 'ict', …) — not shown to the operator. */   key: string;
  /** Chip label in the switcher ('AOI', 'ICT'). */
  label: string;
  stations: DashboardStation[];
}
