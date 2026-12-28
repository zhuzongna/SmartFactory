/**
 * Data structures for the iTAC REST API.
 * request and response payloads.
 */

export interface RegLoginRequestBody {
  sessionValidationStruct: {
    stationNumber: string;
    stationPassword: string;
    user: string;
    password: string;
    client: string;
    registrationType: string;
    systemIdentifier: string;
  };
}

export interface RegLoginResponse {
  result?: {
    return_value?: number;
    sessionContext?: {
      sessionId?: string;
      persId?: string;
      locale?: string;
    };
  };
}

export interface KpiRequestBody {
  sessionContext: {
    sessionId: string;
    persId: string;
    locale: string;
  };
  stationNumber: string;
  fromDate: number;
  toDate: number;
  performanceIndicatorResultKeys: string[];
  mdeAmountResultKeys: string[];
  mdePlannedCycleTimeResultKeys: string[];
  mdeShiftTimeResultKeys: string[];
  mdeConditionTimeResultKeys: string[];
  mdePerformanceResultKeys: string[];
}

export interface KpiResponse {
  result?: {
    return_value?: number;
    /**
     * iTAC returns these as STRINGS ("100.0", "0.0", "0"), not numbers.
     * Normalisation happens once in ItacService.getKpi().
     */
    performanceIndicatorResultValues?: (string | number)[];
  };
}

/** Fixed order of performanceIndicatorResultKeys used by the legacy code. */
export const KPI_RESULT_KEYS = [
  'AVAILABILITY', // index 0
  'EFFICIENCY', // index 1
  'OEE', // index 2
  'FIRST_PASS_YIELD', // index 3
  'YIELD', // index 4
  'QUANTITY_PASS', // index 5
  'QUANTITY_PASS_FPY', // index 6
  'QUANTITY_TOTAL' // index 7
] as const;

/** Index of each KPI inside the flat performanceIndicatorResultValues array. */
export const KPI_INDEX = {
  availability: 0,
  efficiency: 1,
  oee: 2,
  firstPassYield: 3,
  yield: 4,
  quantityPass: 5,
  quantityPassFpy: 6,
  quantityTotal: 7
} as const;

/** Maps the flat iTAC result array into a frontend-friendly object. */
export interface KpiResult {
  availability: number;
  efficiency: number;
  oee: number;
  firstPassYield: number;
  yieldRate: number;
  quantityPass: number;
  quantityPassFpy: number;
  quantityTotal: number;
}

/** ================= Station conditions (mdcGetStationConditionsByFilter) ================= */

/**
 * Only CONDITION_DESC is requested for the dashboard header. With a single
 * result key iTAC returns ONE cell per condition record, but the legacy code
 * defensive-handles both a flat array and a nested one, so `conditionResultValues`
 * is typed loosely and normalised in the service.
 */
export const CONDITION_RESULT_KEYS = ['CONDITION_DESC'] as const;

export interface ConditionFilterEntry {
  key: string;
  value: number;
}

export interface StationConditionRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  objectType: number;
  stationArray: string[];
  conditionCodeArray: string[];
  conditionTypeArray: string[];
  messageTypeArray: string[];
  detectionPointArray: string[];
  resourceArray: string[];
  conditionResultFilter: ConditionFilterEntry[];
  conditionResultKeys: string[];
}

export interface StationConditionResponse {
  result?: {
    return_value?: number;
    conditionResultValues?: unknown[];
  };
}

/** ================= Station settings (trGetMultiStationSettings) ================= */

export interface StationSettingsRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  stationMultiSettingsResultKeys: string[];
}

export interface StationSettingsResponse {
  result?: {
    return_value?: number;
    stationMultiSettingsResultValues?: (string | number)[];
  };
}

/**
 * Narrow column set for the KPI dashboard one-liner.
 *
 * Same action, different keys — and that matters: some stations (the SAKI AOI
 * line among them) reject the 9-key request but answer the 4-key one. Legacy
 * `dashboardCode:getStationSettingProduct()` used exactly these four
 * (itacDashboard.js line 6843), so the dashboard must too.
 */
export const STATION_PRODUCT_KEYS = ['PART_NUMBER', 'PART_DESC', 'WORKORDER_NUMBER', 'POSITION'] as const;

export interface StationProduct {
  partNumber: string;
  partDesc: string;
  workOrderNumber: string;
  position: string;
}



/** ================= Serial number history ================= */

export interface SerialHistoryRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  serialNumber: string;
  serialNumberPos: number;
  processLayer: number;
  desolvingSerialNumber: number;
  desolvingLevel: number;
  bookingResultKeys: string[];
  failureDataResultKeys: string[];
  failureSlipDataResultKeys: string[];
  measureDataResultKeys: string[];
}

export interface SerialHistoryResponse {
  result?: {
    return_value?: number;
    partNumber?: string;
    partDesc?: string;
    workOrderNumber?: string;
    quantity?: number | string;
    bookingResultValues?: (string | number)[];
    failureDataResultValues?: (string | number)[];
    /**
     * Failure-note block. FLAT in practice (7 values per slip); typed `unknown`
     * so the nested object form can be tolerated too — see
     * ItacService.toSlipMatrix.
     */
    failureSlipDataResultValues?: unknown[];
    measureDataResultValues?: (string | number)[];
  };
}

export interface SerialHistoryResult {
  returnValue: number;
  partNumber: string;
  partDesc: string;
  workOrderNumber: string;
  quantity: string;
  bookingRows: string[][];
  /**
   * One row per failure note (slip), SERIAL_SLIP_KEYS columns wide — the
   * source of the Failure Data table. The legacy `failureDataResultValues`
   * block is no longer requested (it always came back empty), so there is no
   * `failureRows` here any more.
   */
  failureSlips: string[][];
  measureRows: string[][];
}

/** ================= Repair popup: serial history (TEST-free, production iTAC) ================= */

/** Display columns of the Repair popup's upper history table. */
export const REPAIR_HISTORY_KEYS = [
  'BOOK_REFERENCE',
  'PROCESS_LAYER',
  'SEQUENCE_NUMBER',
  'STATION_DESC',
  'WORKSTEP_DESC'
] as const;

/**
 * API result keys for Repair history. The three extra keys are HIDDEN: iTAC
 * often returns the whole serial history even when a station is supplied, so
 * the UI needs the numeric station, work step and failed state to keep only
 * the clicked booking row.
 */
export const REPAIR_HISTORY_REQUEST_KEYS = [
  ...REPAIR_HISTORY_KEYS,
  'STATION_NUMBER',
  'WORKSTEP_NUMBER',
  'BOOK_STATE'
] as const;

/** One normalised row of the Repair popup's upper history table. */
export interface RepairHistoryRow {
  bookReference: string;
  processLayer: string;
  sequence: string;
  station: string;
  workstep: string;
  /** Hidden: numeric station used to filter to the clicked Booking row. */
  stationNumber: string;
  /** Hidden: work step number used to filter to the clicked Booking row. */
  workstepNumber: string;
  /** Hidden: BOOK_STATE; only 1 (Failed) is a repairable booking. */
  bookState: string;
}

export interface RepairHistoryResult {
  returnValue: number;
  rows: RepairHistoryRow[];
  workOrderNumber: string;
  partNumber: string;
  partDesc: string;
  quantity: string;
}

export const SERIAL_BOOKING_KEYS = [
  // Booking History column order: Date / State / Valid / Sequence / Station /
  // Diagnosis station / Layer / Work step.
  'BOOK_DATE',
  'BOOK_STATE',
  'BOOKING_VALID',
  'SEQUENCE_NUMBER',
  'STATION_DESC',
  'STATION_DIAG_DESC',
  'PROCESS_LAYER',
  'WORKSTEP_NUMBER'
] as const;

/**
 * API result keys for Booking History. STATION_NUMBER / WORKSTEP_DESC are
 * requested but NOT displayed: the Repair popup uses them to match the clicked
 * row's numeric station and work step against the history it receives back.
 */
export const SERIAL_BOOKING_REQUEST_KEYS = [
  ...SERIAL_BOOKING_KEYS,
  'STATION_NUMBER',
  'WORKSTEP_DESC'
] as const;

/**
 * Legacy failure-data field set (failureDataResultKeys).
 *
 * NOT requested any more: the live API answers with 0 keys for this block on
 * the serials checked (2026-11), so the old "Failure Data" table never
 * rendered. The Failure Data table is now built from the slip block below.
 * Kept only as the record of what the endpoint still supports.
 */
export const SERIAL_FAILURE_KEYS = [
  'COMP_NAME',
  'FAILURE_TYPE_CODE',
  'FAILURE_TYPE_DESC',
  'FAILURE_CAUSE_DESC',
  'STATION_NUMBER',
  'WORKSTEP_NUMBER',
] as const;

export const SERIAL_MEASURE_KEYS = [
  'SEQUENCE_NUMBER',
  'WORKSTEP_NUMBER',
  'STATION_DESC',
  'MEASURE_NAME',
  'MEASURE_VALUE',
  'NOMINAL',
  'UPPER_LIMIT',
  'MEASURE_FAIL_CODE'
] as const;

/**
 * One failure slip = one row of the Failure Data table.
 *
 * ORDER IS LOAD-BEARING. The result values arrive as ONE FLAT array and
 * `toMatrix()` splits that array by this list's length, so the key at index i
 * must be exactly the i-th key sent in `failureSlipDataResultKeys`. The
 * column order the operator sees (Date first, Repair last) is decided in the
 * template, not here.
 *
 * INFO is a multi-line diagnostic blob
 * ('Fehlertyp: …\nFailure code: …\nMin : …'), shown truncated in the table
 * and in full inside the View note popup.
 */
export const SERIAL_SLIP_KEYS = [
  'BOOK_DATE',
  'COMP_NAME',
  'INFO',
  'SEQUENCE_NUMBER',
  'STATION_NUMBER',
  'TEST_STEP_NAME',
  'WORKSTEP_NUMBER'
] as const;

/** ================= Panel membership + per-PCB route (Panel Info) ================= */

export interface PanelMemberRefRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  serialNumberRef: string;
  serialNumberRefPos: number;
}

export interface PanelMemberRefResponse {
  result?: {
    return_value?: number;
    serialNumberArray?: {
      serialNumber?: string;
      serialNumberPos?: number | string;
      serialNumberOld?: string;
    }[];
  };
}

/** One sub-PCB of a panel, as returned by trGetSerialNumberBySerialNumberRef. */
export interface PanelMember {
  serialNumber: string;
  /** 1-based position on the panel; position 1 IS the panel reference. */
  serialNumberPos: number;
}

export interface PanelMembersResult {
  returnValue: number;
  members: PanelMember[];
}

/**
 * Narrow booking key set for the per-PCB route query behind the Panel Info
 * table — just enough to say WHERE a PCB is in the route and whether it
 * passed. No failure/measure payloads: a 50-PCB panel must not drag fifty
 * full histories across the wire.
 */
export const PANEL_HISTORY_KEYS = ['BOOK_STATE', 'PROCESS_LAYER', 'STATION_NUMBER', 'WORKSTEP_DESC'] as const;

/** One PCB's route history, narrowed to PANEL_HISTORY_KEYS. */
export interface PanelPcbHistoryResult {
  returnValue: number;
  partNumber: string;
  partDesc: string;
  workOrderNumber: string;
  quantity: string;
  /** Rows in PANEL_HISTORY_KEYS order. */
  bookingRows: string[][];
}

/** ================= Next production step (trGetNextProductionStep) ================= */

/**
 * Full field set for the Panel Info serial-number detail popup. The same call
 * also feeds the table's Workstep Description column: requesting all ten
 * fields once per PCB avoids a second round-trip when an operator clicks the
 * serial number.
 */
export const PRODUCTION_STEP_RESULT_KEYS = [
  'ERP_GROUP_DESC',
  'ERP_GROUP_NUMBER',
  'PROCESS_LAYER',
  'SERIAL_NUMBER',
  'SERIAL_NUMBER_POS',
  'STATION_NUMBER',
  'WORKSTEP_DESC',
  'WORKSTEP_NUMBER',
  'WORKSTEP_STATE',
  'WORKSTEP_STATION_STATE'
] as const;

export type ProductionStepKey = (typeof PRODUCTION_STEP_RESULT_KEYS)[number];

/** One normalised next-production-step row, keyed by the API's own field names. */
export type ProductionStepRow = Record<ProductionStepKey, string>;

export interface NextProductionStepRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  serialNumber: string;
  serialNumberPos: number;
  functionMode: number;
  stateCheck: number;
  confirmFlag: number;
  productionStepResultKeys: string[];
}

export interface NextProductionStepResponse {
  result?: {
    return_value?: number;
    /**
     * With the full key set iTAC returns one object per step. Older single-key
     * calls returned a flat cell array; both shapes (plus nested row arrays)
     * are normalised in ItacService.getNextProductionStep.
     */
    productionStepResultValues?: unknown[];
  };
}

/** Normalised next-step rows plus the derived description used by Panel Info. */
export interface NextProductionStepResult {
  returnValue: number;
  workstepDesc: string;
  rows: ProductionStepRow[];
}

/** ================= Work order activation ================= */

export interface ActivateWorkOrderRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  workOrderNumber: string;
  serialNumber: number;
  serialNumberPos: number;
  processLayer: number;
  flag: number;
}

export interface ActivateWorkOrderResponse {
  result?: {
    return_value?: number;
  };
}

/**
 * Work-order station numbers, keyed by plant id then by the friendly line key.
 *
 * A "Line1" key does NOT mean the same machine in every plant — e.g. 0002's
 * Line5 is 01020096 while 0530's Line5 is 05300140011. Never merge two plants'
 * numbers: both the dropdown and the trActivateWorkOrder call must read the
 * SAME map for the current plant (see getWorkOrderStationMap).
 */
export const WORK_ORDER_STATION_MAP_BY_PLANT: Record<string, Record<string, string>> = {
  '0480': {
    'Line1': '048001100001',
    'Line2': '048001400001',
    'Line3': '048001400002'
  },
  '0002': {
    'Line1': '01020020',
    'Line2': '01020021',
    'Line5': '01020096',
    'Line6': '01020030'
  },
  '0530': {
    'Line1': '05300120003',
    'Line2': '05300120004',
    'Line3': '05300140007',
    'Line4': '05300140008',
    'Line5': '05300140011',
    'Line6': '05300140014',
    'Line7': '05300140013'
  }
};

/**
 * Returns the station map for `plantId`, falling back to the default plant
 * (0480) only when the id is genuinely unknown. This keeps the Activate Work
 * Order dropdown and the API call in lockstep — both resolve the same config.
 */
export function getWorkOrderStationMap(plantId: string): Record<string, string> {
  return WORK_ORDER_STATION_MAP_BY_PLANT[plantId] ?? WORK_ORDER_STATION_MAP_BY_PLANT['0480'] ?? {};
}

/** @deprecated Use {@link getWorkOrderStationMap} with the current plant id. */
export const WORK_ORDER_STATION_MAP: Record<string, string> = WORK_ORDER_STATION_MAP_BY_PLANT['0480'];

/** ================= Generic customFunction ================= */

export interface CustomFunctionRequestBody {
  sessionContext: SessionContext;
  methodName: string;
  inArgs: (string | number)[];
}

export interface CustomFunctionResponse {
  result?: {
    return_value?: number;
    outArgs?: (string | number)[];
  };
}

export interface SessionContext {
  sessionId: string;
  persId: string;
  locale: string;
}

/** ================= Manual Booking: trUploadState (TEST system only) ================= */

/** The three fields requested back from trUploadState (declared, not sent as values). */
export const SERIAL_UPLOAD_KEYS = ['ERROR_CODE', 'SERIAL_NUMBER', 'SERIAL_NUMBER_STATE'] as const;

/** Only the five operator-supplied fields; all other payload fields are fixed. */
export interface UploadStateParams {
  stationNumber: string;
  /** 0 component side / 1 soldering side / 2 position independent. */
  processLayer: number;
  /** One serial per call — the page loops over pasted lines itself. */
  serialNumberRef: string;
  /** 0 pass / 1 fail / 2 scrap. */
  serialNumberState: number;
  /** 0 single panel / 1 multiple panel. */
  duplicateSerialNumber: number;
}

export interface UploadStateRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  processLayer: number;
  serialNumberRef: string;
  serialNumberRefPos: number;
  serialNumberState: number;
  duplicateSerialNumber: number;
  bookDate: number;
  cycleTime: number;
  serialNumberUploadKeys: string[];
  serialNumberUploadValues: string[];
}

export interface UploadStateResponse {
  result?: {
    return_value?: number;
    serialNumberResultValues?: (string | number)[];
  };
}

export interface UploadStateResult {
  returnValue: number;
  serialNumberResultValues: string[];
}

/** ================= Manual Booking: trCheckSerialNumberState (TEST only) ================= */

/** Fields requested back from trCheckSerialNumberState. */
export const SERIAL_STATE_RESULT_KEYS = ['SERIAL_NUMBER', 'SERIAL_NUMBER_POS', 'SERIAL_NUMBER_STATE'] as const;

/** Only the operator-supplied fields; all other payload fields are fixed. */
export interface CheckStateParams {
  stationNumber: string;
  /** 0 component side / 1 soldering side / 2 position independent. */
  processLayer: number;
  /** 0 single panel / 1 multiple panel (API name: checkMultiBoard). */
  checkMultiBoard: number;
  /** A single serial — with checkMultiBoard=1 the API resolves the whole panel. */
  serialNumber: string;
}

export interface CheckStateRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  processLayer: number;
  checkMultiBoard: number;
  serialNumber: string;
  serialNumberPos: number;
  serialNumberStateResultKeys: string[];
}

/** One row of the check result. */
export interface SerialStateRow {
  serialNumber: string;
  serialNumberPos: number;
  serialNumberState: number;
}

export interface CheckStateResponse {
  result?: {
    return_value?: number;
    /** Either an array of objects keyed by SERIAL_STATE_RESULT_KEYS, or a flat
     *  array in that key order — both shapes occur in the wild. */
    serialNumberStateResultValues?: unknown[];
  };
}

export interface CheckStateResult {
  returnValue: number;
  /** Sorted ascending by serialNumberPos. */
  rows: SerialStateRow[];
}

/** ================= Manual Booking: trGetSerialNumberBySerialNumberRef (TEST only) ================= */

/** Only the two operator-supplied fields; serialNumberRefPos is fixed at -1. */
export interface SerialByRefParams {
  stationNumber: string;
  /** Panel reference (first PCB) normally, but any member PCB also resolves the panel. */
  serialNumberRef: string;
}

export interface SerialByRefRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  serialNumberRef: string;
  serialNumberRefPos: number;
}

/** One member row of the resolved panel. */
export interface SerialByRefRow {
  serialNumber: string;
  /** 1-based position on the panel; position 1 IS the reference PCB. */
  serialNumberPos: number;
  /** Usually empty in live data, kept so the audit table matches the API. */
  serialNumberOld: string;
}

export interface SerialByRefResponse {
  result?: {
    return_value?: number;
    /**
     * REST tool prints objects (camelCase keys); raw JSON may use UPPER_SNAKE
     * keys or a flat array — all three shapes are normalised in the service.
     */
    serialNumberArray?: unknown[];
  };
}

export interface SerialByRefResult {
  returnValue: number;
  /** Sorted ascending by serialNumberPos. */
  rows: SerialByRefRow[];
}

/** ================= Manual Booking: trAssignSerialNumberMergeAndUploadState (TEST only) ================= */

/** One user-editable row of serialNumberArray[]. */
export interface MergeSerialData {
  serialNumber: string;
  serialNumberPos: number;
  /** Empty UI input is sent as null, matching the REST tool example. */
  serialNumberOld: string | null;
}

/** Operator-supplied fields; serialNumberRefPos / doUploadState / serialNumberState stay fixed. */
export interface AssignMergeUploadParams {
  stationNumber: string;
  /** 0 component side / 1 soldering side / 2 position independent. */
  processLayer: number;
  serialNumberRef: string;
  serialNumberArray: MergeSerialData[];
  serialNumberSlave: string;
  /** 0 single panel / 1 multiple panel. */
  multiplePanel: number;
}

export interface AssignMergeUploadRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  processLayer: number;
  serialNumberRef: string;
  /** Fixed at -1. */
  serialNumberRefPos: number;
  serialNumberArray: MergeSerialData[];
  serialNumberSlave: string;
  /** Fixed defaults; multiplePanel is now operator-selected. */
  doUploadState: number;
  serialNumberState: number;
  multiplePanel: number;
}

export interface AssignMergeUploadResponse {
  result?: {
    return_value?: number;
  };
}

export interface AssignMergeUploadResult {
  returnValue: number;
}

/** ================= Merge Client: full MPA flow (TEST system only) ================= */

/**
 * Station used by every Merge Client call. The MPA reference JS ran against a
 * Sofia station; the TEST machine at scnt2838 is a 0480 station, so all five
 * actions are anchored to this ONE station (user decision). It is fixed here
 * rather than read from PlantContextService on purpose: Merge Client is a
 * TEST-only feature and must never follow the operator's selected plant — a
 * plant switch in the top bar cannot send these writes to a live iTAC.
 */
export const MERGE_STATION_NUMBER = '048001100001';

/**
 * trAssignSerialNumberForProductOrWorkOrder — registers the master PRODUCT
 * LABEL on the (already activated) work order.
 *
 * The reference MPA call sends partNumber and bomVersion as literal "-1"
 * STRINGS and an EMPTY serialNumberArray: there is nothing to merge into the
 * label yet, the PCBs are attached in the later trVerifyMerge / trMergeParts
 * steps. activateWorkOrder=1 is what actually binds the label to the order.
 */
export interface MergeAssignMasterRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  workOrderNumber: string;
  /** Literal "-1" for the master-label registration. */
  partNumber: string;
  /** Literal "-1" in the reference call. */
  bomVersion: string;
  /** The PRODUCT LABEL serial (NOT the work order). */
  serialNumberRef: string;
  /** Numeric -1, following the existing Angular convention (the JS used "-1"). */
  serialNumberRefPos: number;
  processLayer: number;
  serialNumberArray: MergeSerialData[];
  activateWorkOrder: number;
}

/**
 * trVerifyMerge — checks that a half-finished PCB has the preceding production
 * step before it may be merged into the master PRODUCT LABEL.
 */
export interface MergeVerifyRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  /** The PCB being merged in (the "slave"). */
  serialNumberSlave: string;
  serialNumberSlavePos: number;
  /** The master PRODUCT LABEL (NOT the work order). */
  serialNumberMaster: string;
  serialNumberMasterPos: number;
  checkMultiBoard: number;
}

/** trMergeParts — attaches one PCB to the master PRODUCT LABEL. */
export interface MergePartsRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  processLayer: number;
  duplicateSerialNumber: number;
  serialNumberMaster: string;
  serialNumberMasterPos: number;
  serialNumberSlave: string;
  serialNumberSlavePos: number;
}

/**
 * trRemoveSerialNumberFromOrder — used ONLY to clear a STALE product-label
 * assignment: when trAssignSerialNumberForProductOrWorkOrder returns -206
 * ("already assigned to this work order"), the label is removed here and the
 * assignment is retried. This mirrors the MPA reference JS remove+retry flow.
 *
 * Only the serial number is removed — workOrderNumber is deliberately NOT in
 * the payload (the reference code notes the MES payload has no such field).
 */
export interface MergeRemoveRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  removeSerialNumberKeys: Array<{ key: string; value: string }>;
}

/**
 * trUploadState — the FINAL step, for the PRODUCT LABEL only. No state upload
 * is performed for individual PCBs (MPA reference rule).
 *
 * cycleTime=-1 per user decision. The three upload keys are declared but NO
 * values are sent — that is exactly what the MPA reference call does, so a
 * `serialNumberUploadValues` field is deliberately absent here.
 */
export interface MergeUploadStateRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  processLayer: number;
  /** The PRODUCT LABEL serial. */
  serialNumberRef: string;
  serialNumberRefPos: number;
  serialNumberState: number;
  duplicateSerialNumber: number;
  bookDate: number;
  cycleTime: number;
  serialNumberUploadKeys: string[];
}

/** Shared response shape of all five Merge Client actions. */
export interface MergeActionResponse {
  result?: {
    return_value?: number;
  };
}

/** One row of the Execute result table — one executed iTAC action. */
export interface MergeStep {
  /** 1-based execution order. */
  index: number;
  /** iTAC action name, e.g. "trVerifyMerge". */
  action: string;
  /** Human-readable description of what this step did. */
  description: string;
  /** Serial / work order this step acted on. */
  subject: string;
  /** iTAC return_value. */
  returnValue: number;
  success: boolean;
  /** Resolved MES error text when returnValue != 0, else ''. */
  errorText: string;
  /**
   * True for the -206 probe on the assign step, whose non-zero result is
   * EXPECTED and triggers a remove + re-assign. Shown as a neutral "Retry"
   * state (not a red "Failed"), since the flow is designed to continue past it.
   */
  retry?: boolean;
}

/** Inputs to one Merge Client Execute (one form submission). */
export interface MergeRunParams {
  workOrder: string;
  productLabel: string;
  /**
   * Slave PCB serials, count driven by how many BOM parts have
   * ATTRIBUTE_1 = 1 in iTAC part master. Each gets one Verify + one Merge step, in order.
   */
  pcbSerials: string[];
}

/** Outcome of one Execute. The first failing step stops the run. */
export interface MergeRunResult {
  success: boolean;
  steps: MergeStep[];
  /** 1-based index of the step that stopped the run; null when all passed. */
  failedStep: number | null;
}

/** ================= Merge Client: dynamic PCB count (BOM + iTAC part master) ================= */

/** One key of the `bomDataFilter` array sent to mdataGetBomData. */
export interface BomDataFilterItem {
  key: string;
  value: string | number;
}

/**
 * mdataGetBomData request, on the TEST iTAC. The station is the fixed merge
 * station; the filter asks for the scanned work order's BOM; only PART_NUMBER
 * is requested back — that is all we need to look up ATTRIBUTE_1.
 */
export interface BomDataRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  bomDataFilter: BomDataFilterItem[];
  bomDataResultKeys: string[];
}

/** mdataGetBomData response. PART_NUMBER rows can be objects or flat values. */
export interface BomDataResponse {
  result?: {
    return_value?: number;
    bomDataResultValues?: unknown[];
  };
}

/** One key of the `partFilter` array sent to mdataGetPartData. */
export interface PartDataFilterItem {
  key: string;
  value: string | number;
}

/**
 * mdataGetPartData request, on the TEST iTAC. One call per distinct BOM part.
 * Only ATTRIBUTE_1 is requested: 1 = in-house production, any other value
 * means the part cannot be merged as a slave PCB.
 */
export interface PartDataRequestBody {
  sessionContext: SessionContext;
  stationNumber: string;
  partFilter: PartDataFilterItem[];
  partDataResultKeys: string[];
}

/** mdataGetPartData response. ATTRIBUTE_1 rows can be objects or flat values. */
export interface PartDataResponse {
  result?: {
    return_value?: number;
    partDataResultValues?: unknown[];
  };
}
