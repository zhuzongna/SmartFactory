import { PlantProfile } from './plant.model';
import { DashboardStation } from './stations';

/** Site the app falls back to when the URL carries no `plant` parameter. */
export const DEFAULT_PLANT_ID = '0480';

/**
 * KPI Dashboard stations for Jinan (single group → one wall, no switcher).
 *
 * Legacy `dashboardCode/angular-cn.js` hard-coded exactly one AOI line. Only
 * stations that actually report KPI data belong here — the rest of the global
 * STATIONS list (laser lines, ICT 2) has no confirmed FPY figures, and
 * guessing numbers would query the wrong machine.
 *
 * AOI Line 1 — note the odd pair: KPIs come from the AOI machine (…1600001)
 * while the machine-state text comes from …1500001. That mismatch is inherited
 * from the legacy dashboard and is kept because it is what the plant watches.
 *
 * ICT 1 — KPIs and product data only; there is no machine-state feed, so
 * `conditionStationNumber` is omitted and the card shows no state line.
 */
const JINAN_AOI_STATIONS: DashboardStation[] = [
  {
    label: 'AOI Line 1',
    number: '048001600001',
    conditionStationNumber: '048001500001'
  }
];

const JINAN_ICT_STATIONS: DashboardStation[] = [
  {
    label: 'ICT 1',
    number: '048001800001'
  },
  {
    label: 'ICT 2',
    number: '048001800002'
  },
  {
    label: 'TRI ICT 3',
    number: '048001800003'
  }
];


/** Jinan SPI — SAKI 3D-SPI. */
const JINAN_SPI_STATIONS: DashboardStation[] = [
  { label: 'SAKI 3D-SPI Line 1', number: '048001300001' }
];

/** Jinan THT — selective assembly. */
const JINAN_THT_STATIONS: DashboardStation[] = [
  { label: 'Selective Assembly ZSW', number: '048001900001' }
];

/**
 * Sofia AOI lines — dual-station pairs copied VERBATIM from the plant's.
 */
const SOFIA_AOI_STATIONS: DashboardStation[] = [
  { label: 'AOI Line 1', number: '05300160004', conditionStationNumber: '05300150005' },
  { label: 'AOI Line 4', number: '05300160001', conditionStationNumber: '05300150001' },
  { label: 'AOI Line 5', number: '05300160005', conditionStationNumber: '05300150002' },
  { label: 'AOI Line 6', number: '05300160006', conditionStationNumber: '05300150003' },
  { label: 'AOI Line 7', number: '05300160007', conditionStationNumber: '05300150004' },
  { label: 'AOI Line 8', number: '05300160008', conditionStationNumber: '05300150006' }
];

/**
 * Sofia ICT / FPT stations — 13 machines with NO machine-state feed (same as
 * Jinan's ICT 1: KPI + product info only). Sorted by station number; labels
 * are the plant's own vendor names.
 */
const SOFIA_ICT_STATIONS: DashboardStation[] = [
  { label: 'Terradyne ICT 1', number: '05300170001' },
  { label: 'Terradyne ICT 3', number: '05300170003' },
  { label: 'Terradyne ICT 4', number: '05300170004' },
  { label: 'Terradyne ICT 5', number: '05300170006' },
  { label: 'Terradyne ICT 6', number: '05300170007' },
  { label: 'Digitaltest ICT 1', number: '05300170008' },
  { label: 'Digitaltest ICT 2', number: '05300170009' },
  { label: 'SPEA FPT 1', number: '05300170011' },
  { label: 'Digitaltest ICT 3', number: '05300170012' },
  { label: 'Terradyne ICT 7', number: '05300170013' },
  { label: 'Digitaltest ICT 4', number: '05300170015' }
];

/**
 * Sofia SPI — SAKI machines. Station numbers are NOT in line order; copy the
 * plant's list verbatim instead of "fixing" the apparent gaps (Line 2/3).
 */
const SOFIA_SPI_STATIONS: DashboardStation[] = [
  { label: 'SPI SAKI Line 0', number: '05300130000' },
  { label: 'SPI SAKI Line 4', number: '05300130001' },
  { label: 'SPI SAKI Line 5', number: '05300130002' },
  { label: 'SPI SAKI Line 1', number: '05300130003' },
  { label: 'SPI SAKI Line 6', number: '05300130004' },
  { label: 'SPI SAKI Line 7', number: '05300130005' },
  { label: 'SPI SAKI Line 8', number: '05300130006' },
];

/** Sofia THT — AOI MEK. */
const SOFIA_THT_STATIONS: DashboardStation[] = [
  { label: 'AOI MEK 1', number: '05300230001' }
];

/** Sofia EOL — system test / CMMT / CTU / MPA stations. */
const SOFIA_EOL_STATIONS: DashboardStation[] = [
  { label: 'Tester CMMT 1', number: '05300171002' },
  { label: 'Tester CMMT 2', number: '05300171003' },
  { label: 'EQL CMMT-ST', number: '05300171004' },
  { label: 'Tester CMMT 3', number: '05300171005' },
  { label: 'Tester CTU', number: '05300171006' },
  { label: 'Tester MPA E-BOX', number: '05300171007' }
];

/**
 * Scharnhausen AOI lines — 8-digit station numbers (shorter than Jinan's and
 * Sofia's), copied VERBATIM from the plant's station-mapping table. Labels
 * don't track the suffixes (…0050 is Line 6, …0070 is Line 5), so copy the
 * table, never derive a label from a number.
 *
 * No condition stations yet: the plant has not published the KPI-station →
 * condition-station pairs, so `conditionStationNumber` is omitted and the
 * card shows NO state line (same shape as an ICT card). When the mapping
 * lands, add the field per station — no code change needed.
 */
const SCHARNHAUSEN_AOI_STATIONS: DashboardStation[] = [
  { label: 'Line 1', number: '01030010' },
  { label: 'Line 2', number: '01030020' },
  { label: 'Line 6', number: '01030050' },
  { label: 'Line 5', number: '01030070' }
];

/**
 * Scharnhausen ICT — one machine, no machine-state feed. Note the station
 * prefix is 0201, not 0103 like the AOI lines. Copy verbatim.
 */
const SCHARNHAUSEN_ICT_STATIONS: DashboardStation[] = [
  { label: 'Verheiratung CPX-EA Sparrow 1', number: '02010018' }
];

/**
 * Scharnhausen SPI / EOL — labels are the plant's own system-test names;
 * station numbers are copied verbatim (8-digit, prefix 0203, not 0103/0201).
 */
const SCHARNHAUSEN_SPI_STATIONS: DashboardStation[] = [
  { label: 'Systemtest CPV PK1', number: '02030010' }
];

const SCHARNHAUSEN_EOL_STATIONS: DashboardStation[] = [
  { label: 'Systemtest MPAS-14', number: '02030005' },
  { label: 'Systemtest Leo M5', number: '02030006' },
  { label: 'Systemtest CPX-AP-A-Main1', number: '02030008' }
];

/**
 * All plants the frontend knows about.
 *
 * Adding a site = adding one entry here + one reverse-proxy rule on the server.
 * No component changes.
 */
export const PLANTS: PlantProfile[] = [
  {
    id: '0480',
    name: 'Jinan',
    country: 'CN',
    timeZone: 'Asia/Shanghai',
    itacBaseUrl: '/mes/imsapi/rest/actions',
    loginStationNumber: '048001100002',
    // Three groups → segmented switcher (Lines | SPI | THT), one wall at a
    // time. Previously Jinan had only the "lines" group (no switcher).
    stationGroups: [
      { key: 'aoi', label: 'AOI', stations: JINAN_AOI_STATIONS },
      { key: 'ict', label: 'ICT', stations: JINAN_ICT_STATIONS },
      { key: 'spi', label: 'SPI', stations: JINAN_SPI_STATIONS },
      { key: 'tht', label: 'THT', stations: JINAN_THT_STATIONS }
    ],
    locale: 'en_EN'
  },
  {
    id: '0530',
    name: 'Sofia',
    country: 'BG',
    timeZone: 'Europe/Sofia',
    // Sofia iTAC lives at http://sdet3014:9090/mes/... — the frontend only
    // ever sees this path: the reverse proxy (dev: proxy.conf.json, prod:
    // nginx.conf) rewrites /mes-sofia/... to /mes/... on that host.
    itacBaseUrl: '/mes-sofia/imsapi/rest/actions',
    loginStationNumber: '05300192001',
    // Five groups → segmented switcher (AOI | SPI | THT | ICT | EOL), one
    // wall at a time. Sofia has the most stations of any plant; showing them
    // all on one screen would not be readable.
    stationGroups: [
      { key: 'aoi', label: 'AOI', stations: SOFIA_AOI_STATIONS },
      { key: 'spi', label: 'SPI', stations: SOFIA_SPI_STATIONS },
      { key: 'tht', label: 'THT', stations: SOFIA_THT_STATIONS },
      { key: 'ict', label: 'ICT', stations: SOFIA_ICT_STATIONS },
      { key: 'eol', label: 'EOL', stations: SOFIA_EOL_STATIONS }
    ],
    locale: 'en_EN'
  },
  {
    id: '0002',
    name: 'Scharnhausen',
    country: 'DE',
    timeZone: 'Europe/Berlin',
    // Scharnhausen iTAC lives at http://sdet3014:9090/mes/... — the SAME
    // instance as Sofia, so the proxy rewrite is identical; only the frontend
    // path differs (/mes-german vs /mes-sofia) so each plant's traffic stays
    // distinguishable in the proxy logs.
    itacBaseUrl: '/mes-german/imsapi/rest/actions',
    loginStationNumber: '01010010',
    // Four groups → segmented switcher (AOI | SPI | EOL | ICT), same rule as
    // Sofia. AOI cards currently carry no state line (condition stations
    // pending).
    stationGroups: [
      { key: 'aoi', label: 'AOI', stations: SCHARNHAUSEN_AOI_STATIONS },
      { key: 'spi', label: 'SPI', stations: SCHARNHAUSEN_SPI_STATIONS },
      { key: 'eol', label: 'EOL', stations: SCHARNHAUSEN_EOL_STATIONS },
      { key: 'ict', label: 'ICT', stations: SCHARNHAUSEN_ICT_STATIONS }
    ],
    locale: 'de_DE'
  }
];

export function findPlant(id: string): PlantProfile | undefined {
  return PLANTS.find((plant) => plant.id === id);
}

export function getDefaultPlant(): PlantProfile {
  // Non-null assertion is safe: DEFAULT_PLANT_ID is checked to exist in PLANTS.
  return findPlant(DEFAULT_PLANT_ID) as PlantProfile;
}

/**
 * Normalises whatever a caller typed in the URL into a 4-digit site code.
 *
 * The integration tool (PIA) is configured with the URL template
 * `?plant={pro_plantId}`: `{pro_plantId}` is a PIA placeholder that is filled
 * with a SAP plant field, so the value in the address bar can arrive as '480',
 * '0480' or ' 0480 '. All three must reach the same plant or the deep link
 * breaks depending on how the value was maintained. The URL parameter name is
 * always `plant` (see PLANT_PARAM in plant-context.service.ts).
 *
 * @returns the padded code, or '' for anything that cannot be a plant id.
 */
export function normalizePlantId(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) {
    return '';
  }

  const trimmed = raw.trim();

  // Digits only, 1-4 long. Anything longer is a different kind of value
  // (a station number, a GUID) and must not be truncated into a valid plant.
  if (!/^\d{1,4}$/.test(trimmed)) {
    return '';
  }

  return trimmed.padStart(4, '0');
}
