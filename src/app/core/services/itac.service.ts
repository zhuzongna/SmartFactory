import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  ActivateWorkOrderRequestBody,
  ActivateWorkOrderResponse,
  AssignMergeUploadParams,
  AssignMergeUploadRequestBody,
  AssignMergeUploadResponse,
  AssignMergeUploadResult,
  CONDITION_RESULT_KEYS,
  CustomFunctionRequestBody,
  CustomFunctionResponse,
  KPI_INDEX,
  KPI_RESULT_KEYS,
  KpiRequestBody,
  KpiResponse,
  KpiResult,
  NextProductionStepRequestBody,
  NextProductionStepResponse,
  NextProductionStepResult,
  ProductionStepRow,
  PANEL_HISTORY_KEYS,
  PanelMemberRefRequestBody,
  PanelMemberRefResponse,
  PanelMembersResult,
  PanelPcbHistoryResult,
  PRODUCTION_STEP_RESULT_KEYS,
  RegLoginRequestBody,
  RegLoginResponse,
  REPAIR_HISTORY_KEYS,
  REPAIR_HISTORY_REQUEST_KEYS,
  RepairHistoryResult,
  RepairHistoryRow,
  SERIAL_BOOKING_REQUEST_KEYS,
  SERIAL_MEASURE_KEYS,
  SERIAL_SLIP_KEYS,
  SERIAL_STATE_RESULT_KEYS,
  CheckStateParams,
  CheckStateRequestBody,
  CheckStateResponse,
  CheckStateResult,
  SerialStateRow,
  SerialHistoryRequestBody,
  SerialHistoryResponse,
  SerialHistoryResult,
  STATION_PRODUCT_KEYS,
  StationConditionRequestBody,
  StationConditionResponse,
  StationProduct,
  StationSettingsRequestBody,
  StationSettingsResponse,
  SERIAL_UPLOAD_KEYS,
  SerialByRefParams,
  SerialByRefRequestBody,
  SerialByRefResponse,
  SerialByRefResult,
  SerialByRefRow,
  UploadStateParams,
  UploadStateRequestBody,
  UploadStateResponse,
  UploadStateResult,
  getWorkOrderStationMap,
  MERGE_STATION_NUMBER,
  MergeActionResponse,
  MergeAssignMasterRequestBody,
  MergeRemoveRequestBody,
  MergeVerifyRequestBody,
  MergePartsRequestBody,
  MergeUploadStateRequestBody,
  MergeRunParams,
  MergeRunResult,
  MergeStep,
  BomDataRequestBody,
  BomDataResponse,
  BomDataFilterItem,
  PartDataRequestBody,
  PartDataResponse
} from '../models/itac.models';
import { PlantContextService } from './plant-context.service';

/** localStorage prefix; the plant id is appended per site. */
const SESSION_KEY_PREFIX = 'itac-session-id';

/**
 * Manual Booking talks to a SEPARATE test iTAC, never a plant's live one.
 * These calls WRITE serial state, so they must not inherit a production
 * session: a valid-looking sessionId from the wrong instance can either fail
 * with an opaque error or — worse — succeed against the wrong database.
 * Everything below (endpoint, storage key, login station) is deliberately
 * independent of PlantContextService.
 */
const TEST_BASE_URL = '/mes-test/imsapi/rest/actions';
const TEST_SESSION_KEY = `${SESSION_KEY_PREFIX}:manual-booking-test`;
const TEST_LOGIN_STATION = '048001100001';

/** "1" -> "st", "2" -> "nd", "3" -> "rd", else "th" (11/12/13 -> "th"). */
function ordinalSuffix(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return 'th';
  }
  switch (n % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
}

/**
 * Merge Client is a TEST-only MPA feature. processLayer is fixed at 2 ; 
 * cycleTime=-1 applies only to the
 * final trUploadState call and is written inline there.
 */
const MERGE_PROCESS_LAYER = 2;

/**
 * The full session context issued by the TEST regLogin. iTAC validates
 * sessionId + persId + locale as ONE triple — reusing a sessionId with a
 * different persId/locale (e.g. hardcoded 6 / en_EN) fails with -3
 * "Session is invalid". So we keep whatever regLogin returned and send it
 * back verbatim on every subsequent call.
 */
interface TestSessionContext {
  sessionId: string;
  persId: string;
  locale: string;
}

/**
 * iTAC MES client.
 *
 * Multi-plant: every request is addressed to `plant.itacBaseUrl` and logged in
 * with `plant.loginStationNumber`. Which plant that is comes from
 * PlantContextService, so callers keep passing only what is genuinely theirs
 * (a station number, a work order) and never thread a plant id through.
 *
 */
@Injectable({ providedIn: 'root' })
export class ItacService {
  private readonly http = inject(HttpClient);
  private readonly plantContext = inject(PlantContextService);
  private sessionId: string | null = null;

  /** Plant the cached session belongs to — see sessionKey(). */
  private sessionPlantId = '';

  /**
   * Shared in-flight login. Pages now fire several actions concurrently
   * (KPI + station settings + conditions), and without this guard each one
   * would see sessionId === null on first load and start its own login.
   */
  private loginInFlight: Promise<string> | null = null;

  /** TEST-system session context — never shared with any plant session above. */
  private testSessionContext: TestSessionContext | null = null;
  private testLoginInFlight: Promise<TestSessionContext> | null = null;

  /**
   * Why not just `getSessionId()` in the constructor: every constructor
   * dependency (HttpClient -> interceptors, PlantContextService) has already
   * been built at that point, so reading localStorage here cannot recurse. But
   * it CAN happen before the plant has been resolved, so the read is delegated
   * to ensureSessionPlant(), which re-checks the plant on every request.
   */
  constructor() {
    this.ensureSessionPlant();
    // Test session is namespaced separately — it survives reloads just like
    // the plant sessions, but can never be swapped in by ensureSessionPlant().
    // Cache the WHOLE context (not just the id) so persId/locale stay exactly
    // as regLogin issued them across a page reload.
    const cachedTest = localStorage.getItem(TEST_SESSION_KEY);
    if (cachedTest) {
      try {
        const parsed: unknown = JSON.parse(cachedTest);
        // Older builds stored a bare sessionId string here, which JSON.parse
        // turns into a number. Only accept a real context object.
        if (
          parsed &&
          typeof parsed === 'object' &&
          typeof (parsed as TestSessionContext).sessionId === 'string'
        ) {
          this.testSessionContext = parsed as TestSessionContext;
        } else {
          localStorage.removeItem(TEST_SESSION_KEY);
        }
      } catch {
        localStorage.removeItem(TEST_SESSION_KEY);
      }
    }
  }

  /** Returns the current session id (may be null). */
  getSessionId(): string | null {
    this.ensureSessionPlant();
    return this.sessionId;
  }

  /** Logs in to iTAC and caches the sessionId. */
  async login(): Promise<string> {
    const plant = this.plantContext.plant();

    const body: RegLoginRequestBody = {
      sessionValidationStruct: {
        stationNumber: plant.loginStationNumber,
        stationPassword: '',
        user: '',
        password: '',
        client: '01',
        registrationType: 'S',
        systemIdentifier: 'RESTcallTest(extern)'
      }
    };

    const response = await this.post<RegLoginResponse>('regLogin', body);
    const sessionId = response?.result?.sessionContext?.sessionId;

    if (!sessionId) {
      throw new Error('Login failed: iTAC did not return a sessionId.');
    }

    this.sessionId = sessionId;
    this.sessionPlantId = plant.id;
    localStorage.setItem(this.sessionKey(plant.id), sessionId);
    return sessionId;
  }

  /** Fetches KPI data for a station and time range. */
  async getKpi(stationNumber: string, fromDate: number, toDate: number): Promise<KpiResult> {
    const sessionId = await this.ensureSession();

    const body: KpiRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      stationNumber,
      fromDate,
      toDate,
      performanceIndicatorResultKeys: [...KPI_RESULT_KEYS],
      mdeAmountResultKeys: [],
      mdePlannedCycleTimeResultKeys: [],
      mdeShiftTimeResultKeys: [],
      mdeConditionTimeResultKeys: [],
      mdePerformanceResultKeys: []
    };

    const response = await this.post<KpiResponse>('mdcGetKeyPerformanceIndicators', body);

    // return_value is normally 0; a missing value must still fail, and a "0" string
    // must still pass — hence the explicit null check before Number().
    const rawReturn: unknown = response?.result?.return_value;
    const returnValue = rawReturn === undefined || rawReturn === null ? -1 : Number(rawReturn);
    if (returnValue !== 0) {
      throw new Error(`iTAC returned error code: ${String(rawReturn)}`);
    }

    // iTAC sends every KPI as a string ("100.0", "0.0", "0"). Convert once here so
    // every consumer downstream works with real numbers (toFixed, %, stroke-dasharray).
    const values = response?.result?.performanceIndicatorResultValues ?? [];
    const at = (index: number): number => this.toNumber(values[index]);

    return {
      availability: at(KPI_INDEX.availability),
      efficiency: at(KPI_INDEX.efficiency),
      oee: at(KPI_INDEX.oee),
      firstPassYield: at(KPI_INDEX.firstPassYield),
      yieldRate: at(KPI_INDEX.yield),
      quantityPass: at(KPI_INDEX.quantityPass),
      quantityPassFpy: at(KPI_INDEX.quantityPassFpy),
      quantityTotal: at(KPI_INDEX.quantityTotal)
    };
  }

  /**
   * Fetches the four columns the KPI dashboard header needs: part number,
   * part description, work order number and position.
   *
   * Deliberately a narrower key set than the full station-setup request: some
   * stations (the SAKI AOI line among them) answer a 4-key request but reject
   * the wider 9-key one — that is why the dashboard used to show "Work order
   * info unavailable".
   *
   * Legacy: dashboardCode:itacChinaDashboard-api.js getStationSettingProduct().
   *
   * @returns the first setup record, or null when the station has no active
   *          work order. A *failed* request still throws — the caller must be
   *          able to tell "cannot ask" apart from "asked, nothing running".
   */
  async getStationProduct(stationNumber: string): Promise<StationProduct | null> {
    const sessionId = await this.ensureSession();

    const body: StationSettingsRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      stationNumber,
      stationMultiSettingsResultKeys: [...STATION_PRODUCT_KEYS]
    };

    const response = await this.post<StationSettingsResponse>('trGetMultiStationSettings', body);

    const rawReturn: unknown = response?.result?.return_value;
    const returnValue = rawReturn === undefined || rawReturn === null ? -1 : Number(rawReturn);
    if (returnValue !== 0) {
      throw new Error(`iTAC returned error code: ${String(rawReturn)}`);
    }

    const values = response?.result?.stationMultiSettingsResultValues ?? [];
    const row = this.toMatrix(values, STATION_PRODUCT_KEYS.length)[0];

    if (!row || (row[0] ?? '') === '') {
      return null;
    }

    return {
      partNumber: row[0] ?? '',
      partDesc: row[1] ?? '',
      workOrderNumber: row[2] ?? '',
      position: row[3] ?? ''
    };
  }

  /**
   * Returns the station's latest machine-state text (e.g. "Production",
   * "Machine stop"), or '' when the station has never reported a condition.
   *
   * The filter block asks iTAC for the newest single row (MAX_ROWS 1,
   * SORT_FLAG 1) with no time bounds (DATE_FROM/DATE_TO -1), which is what the
   * dashboard header needs — "what is the machine doing right now", not a
   * history. This is deliberately NOT a KPI call: it takes no window, so
   * switching the dashboard between Last hour / Last shift does not change it.
   */
  async getStationCondition(stationNumber: string): Promise<string> {
    if (!stationNumber) {
      return '';
    }

    const sessionId = await this.ensureSession();

    const body: StationConditionRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      stationNumber,
      objectType: 1,
      stationArray: [],
      conditionCodeArray: [],
      conditionTypeArray: [],
      messageTypeArray: [],
      detectionPointArray: [],
      resourceArray: [],
      conditionResultFilter: [
        { key: 'DATE_FROM', value: -1 },
        { key: 'DATE_TO', value: -1 },
        { key: 'MAX_ROWS', value: 1 },
        { key: 'SORT_FLAG', value: 1 }
      ],
      conditionResultKeys: [...CONDITION_RESULT_KEYS]
    };

    const response = await this.post<StationConditionResponse>('mdcGetStationConditionsByFilter', body);
    const values = response?.result?.conditionResultValues ?? [];

    if (values.length === 0) {
      return '';
    }

    // iTAC normally sends a nested row ([[desc]]), but the legacy code also
    // tolerated a flat array. Both shapes are handled so a server-side change
    // degrades to an empty label instead of printing "[object Object]".
    const first = values[0];
    const cell = Array.isArray(first) ? first[0] : first;

    return cell === undefined || cell === null ? '' : String(cell).trim();
  }

  /** Resolves an iTAC error code into human-readable text. */
  async getErrorText(errorCode: number): Promise<string> {
    const sessionId = await this.ensureSession();
    const body = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      errorCode
    };
    const response = await this.post<{ result?: { errorString?: string } }>('imsapiGetErrorText', body);
    return response?.result?.errorString ?? `Unknown error (${errorCode})`;
  }

  /** Same lookup as getErrorText, but on the TEST endpoint — Manual Booking
   *  must not send even this read-only call to a live plant iTAC. */
  async getErrorTextTest(errorCode: number): Promise<string> {
    const sessionContext = await this.ensureTestSession();
    const body = {
      sessionContext,
      errorCode
    };
    const response = await this.postTest<{ result?: { errorString?: string } }>('imsapiGetErrorText', body);
    return response?.result?.errorString ?? `Unknown error (${errorCode})`;
  }

  /**
   * trUploadState — WRITES serial state, so this always goes to the TEST
   * system via /mes-test. Only the five operator fields come from the caller;
   * every other parameter is fixed to the reference call (2026-11-23).
   */
  async uploadState(params: UploadStateParams): Promise<UploadStateResult> {
    const sessionContext = await this.ensureTestSession();

    const body: UploadStateRequestBody = {
      sessionContext,
      stationNumber: params.stationNumber,
      processLayer: params.processLayer,
      serialNumberRef: params.serialNumberRef,
      serialNumberRefPos: -1,
      serialNumberState: params.serialNumberState,
      duplicateSerialNumber: params.duplicateSerialNumber,
      bookDate: -1,
      cycleTime: 0,
      serialNumberUploadKeys: [...SERIAL_UPLOAD_KEYS],
      // The reference call declares three keys but sends NO values (the
      // result values come back empty) — keep that shape verbatim.
      serialNumberUploadValues: []
    };

    const response = await this.postTest<UploadStateResponse>('trUploadState', body);
    return {
      returnValue: response?.result?.return_value ?? -1,
      serialNumberResultValues: (response?.result?.serialNumberResultValues ?? []).map(String)
    };
  }

  /**
   * trCheckSerialNumberState — a READ/CHECK on the TEST iTAC. With
   * checkMultiBoard=1 the API resolves the whole panel from the one serial.
   * return_value=5 ("Not all records processed") is only a warning — callers
   * must still show the returned rows, so only <0 is treated as a failure.
   */
  async checkSerialNumberState(params: CheckStateParams): Promise<CheckStateResult> {
    const sessionContext = await this.ensureTestSession();

    const body: CheckStateRequestBody = {
      sessionContext,
      stationNumber: params.stationNumber,
      processLayer: params.processLayer,
      checkMultiBoard: params.checkMultiBoard,
      serialNumber: params.serialNumber,
      serialNumberPos: -1,
      serialNumberStateResultKeys: [...SERIAL_STATE_RESULT_KEYS]
    };

    const response = await this.postTest<CheckStateResponse>('trCheckSerialNumberState', body);
    const rows = this.toSerialStateRows(response?.result?.serialNumberStateResultValues ?? []);
    rows.sort((a, b) => a.serialNumberPos - b.serialNumberPos);

    return {
      returnValue: response?.result?.return_value ?? -1,
      rows
    };
  }

  /**
   * Accepts both shapes trCheckSerialNumberState has been seen to return:
   *  - an array of objects keyed by SERIAL_STATE_RESULT_KEYS
   *  - a flat array in that key order (3 values per row)
   */
  private toSerialStateRows(values: unknown[]): SerialStateRow[] {
    const rows: SerialStateRow[] = [];
    for (const value of values) {
      if (typeof value === 'object' && value !== null) {
        const cell = value as Record<string, unknown>;
        rows.push({
          serialNumber: String(cell['SERIAL_NUMBER'] ?? ''),
          serialNumberPos: Number(cell['SERIAL_NUMBER_POS'] ?? 0),
          serialNumberState: Number(cell['SERIAL_NUMBER_STATE'] ?? 0)
        });
      }
    }
    // Flat-array fallback: only if no object rows were found.
    if (rows.length === 0 && values.length >= 3) {
      const width = SERIAL_STATE_RESULT_KEYS.length;
      for (let i = 0; i < values.length; i += width) {
        rows.push({
          serialNumber: String(values[i] ?? ''),
          serialNumberPos: Number(values[i + 1] ?? 0),
          serialNumberState: Number(values[i + 2] ?? 0)
        });
      }
    }
    return rows;
  }

  /**
   * trGetSerialNumberBySerialNumberRef on the TEST iTAC — resolves the whole
   * panel from one member serial. Deliberately a SEPARATE method from
   * getPanelMembers() (which uses the PRODUCTION session for Panel Info): this
   * one goes through /mes-test with the isolated test session, so it can never
   * touch live data.
   *
   * Quirk (confirmed 2026-11-24): return_value=-203 'Serial number is not a
   * reference serial number' is only a HINT — the full member array still
   * comes back. Callers must show rows whenever rows.length > 0, regardless of
   * a negative return_value; only an empty array means "nothing found".
   */
  async getSerialByRef(params: SerialByRefParams): Promise<SerialByRefResult> {
    const sessionContext = await this.ensureTestSession();

    const body: SerialByRefRequestBody = {
      sessionContext,
      stationNumber: params.stationNumber,
      serialNumberRef: params.serialNumberRef,
      serialNumberRefPos: -1
    };

    const response = await this.postTest<SerialByRefResponse>('trGetSerialNumberBySerialNumberRef', body);
    const rows = this.toSerialByRefRows(response?.result?.serialNumberArray ?? []);
    rows.sort((a, b) => a.serialNumberPos - b.serialNumberPos);

    return {
      returnValue: response?.result?.return_value ?? -1,
      rows
    };
  }

  /**
   * trAssignSerialNumberMergeAndUploadState — TEST iTAC only.
   *
   * Operator fields arrive from the Manual Booking page; fixed payload fields
   * stay at the reference values (serialNumberRefPos -1, doUploadState 0,
   * serialNumberState 0). multiplePanel is operator-selected. A negative
   * return_value is NOT swallowed: the caller shows it, so -220 can be diagnosed.
   */
  async assignSerialNumberMergeAndUploadState(
    params: AssignMergeUploadParams
  ): Promise<AssignMergeUploadResult> {
    const sessionContext = await this.ensureTestSession();

    const body: AssignMergeUploadRequestBody = {
      sessionContext,
      stationNumber: params.stationNumber,
      processLayer: params.processLayer,
      serialNumberRef: params.serialNumberRef,
      serialNumberRefPos: -1,
      serialNumberArray: params.serialNumberArray.map((row) => ({
        serialNumber: row.serialNumber,
        serialNumberPos: row.serialNumberPos,
        serialNumberOld: row.serialNumberOld
      })),
      serialNumberSlave: params.serialNumberSlave,
      doUploadState: 0,
      serialNumberState: 0,
      multiplePanel: params.multiplePanel
    };

    const response = await this.postTest<AssignMergeUploadResponse>(
      'trAssignSerialNumberMergeAndUploadState',
      body
    );

    return {
      returnValue: response?.result?.return_value ?? -1
    };
  }

  /* ================= Merge Client (TEST-only MPA flow) ================= */

  /**
   * Step 1 of dynamic PCB count: read the work order's BOM on the TEST iTAC
   * and return its DISTINCT PART_NUMBER list. The filter is exactly the one
   * the operator's reference call used — WORKORDER_NUMBER only — and only
   * PART_NUMBER is requested back. Distinct() guards against a construction
   * BOM listing the same part at several mounting places.
   */
  async getBomPartNumbers(workOrder: string): Promise<string[]> {
    const sessionContext = await this.ensureTestSession();
    const filter: BomDataFilterItem[] = [
      { key: 'WORKORDER_NUMBER', value: workOrder.trim() }
    ];
    const body: BomDataRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      bomDataFilter: filter,
      bomDataResultKeys: ['PART_NUMBER']
    };

    const response = await this.postTest<BomDataResponse>('mdataGetBomData', body);
    if (response?.result?.return_value !== 0) {
      const code = response?.result?.return_value;
      throw new Error(`mdataGetBomData failed (return_value=${code ?? 'missing'}).`);
    }

    const values = response?.result?.bomDataResultValues ?? [];
    const parts = values
      .map((value) => {
        if (typeof value === 'object' && value !== null) {
          const cell = value as Record<string, unknown>;
          return String(cell['PART_NUMBER'] ?? cell['partNumber'] ?? '').trim();
        }
        return String(value).trim();
      })
      .filter((part) => part !== '' && part !== '0');

    return Array.from(new Set(parts));
  }

  /**
   * Step 2 of dynamic PCB count: call mdataGetPartData once per DISTINCT BOM
   * part and keep the parts whose ATTRIBUTE_1 is "1" (in-house production).
   * The count of these is the number of Scan PCB fields to render. BOM order
   * is preserved. Any failed lookup, empty result or missing ATTRIBUTE_1
   * aborts the whole work-order resolution with the part number in the error.
   */
  async getInHousePartNumbers(partNumbers: string[]): Promise<string[]> {
    if (partNumbers.length === 0) {
      return [];
    }

    const inHouseParts: string[] = [];

    for (const rawPartNumber of partNumbers) {
      const partNumber = String(rawPartNumber).trim();
      if (partNumber === '') {
        continue;
      }

      const sessionContext = await this.ensureTestSession();
      let response = await this.postTest<PartDataResponse>('mdataGetPartData', {
        sessionContext,
        stationNumber: MERGE_STATION_NUMBER,
        partFilter: [{ key: 'PART_NUMBER', value: partNumber }],
        partDataResultKeys: ['ATTRIBUTE_1']
      } as PartDataRequestBody);

      // A cached TEST session may expire between BOM lookup and the part loop.
      // -3 is the iTAC "Session is invalid" code: re-login once, retry this
      // part only, then surface the normal error if it still fails.
      if (response?.result?.return_value === -3) {
        const refreshed = await this.refreshTestSession();
        response = await this.postTest<PartDataResponse>('mdataGetPartData', {
          sessionContext: refreshed,
          stationNumber: MERGE_STATION_NUMBER,
          partFilter: [{ key: 'PART_NUMBER', value: partNumber }],
          partDataResultKeys: ['ATTRIBUTE_1']
        } as PartDataRequestBody);
      }

      const returnValue = response?.result?.return_value;
      if (returnValue !== 0) {
        throw new Error(
          `mdataGetPartData failed for part ${partNumber} (return_value=${returnValue ?? 'missing'}).`
        );
      }

      const values = response?.result?.partDataResultValues ?? [];
      if (values.length === 0) {
        throw new Error(`mdataGetPartData returned no data for part ${partNumber}.`);
      }

      // With one requested key iTAC normally sends one object per row; a flat
      // value is tolerated too so a payload-shape change cannot silently hide
      // an in-house part.
      const first = values[0];
      let hasAttribute1 = false;
      let attribute1: unknown;

      if (typeof first === 'object' && first !== null) {
        const cell = first as Record<string, unknown>;
        hasAttribute1 =
          Object.prototype.hasOwnProperty.call(cell, 'ATTRIBUTE_1') ||
          Object.prototype.hasOwnProperty.call(cell, 'attribute_1');
        attribute1 = cell['ATTRIBUTE_1'] ?? cell['attribute_1'];
      } else {
        // A flat value is the single requested key itself.
        hasAttribute1 = true;
        attribute1 = first;
      }

      if (!hasAttribute1) {
        throw new Error(`mdataGetPartData returned no ATTRIBUTE_1 field for part ${partNumber}.`);
      }

      // Empty / 0 / any other value means external procurement: skip this part
      // and keep checking the remaining BOM parts. Only "1" is in-house.
      const attribute1Text = attribute1 === undefined || attribute1 === null
        ? ''
        : String(attribute1).trim();

      if (attribute1Text === '1') {
        inHouseParts.push(partNumber);
      }
    }

    return inHouseParts;
  }

  /**
   * Activates the operator's work order on the TEST iTAC. Same payload shape
   * as the production activateWorkOrder(), but anchored to the fixed test
   * station and test session — a plant switch in the top bar cannot send this
   * write to a live iTAC.
   */
  async mergeActivateWorkOrder(workOrder: string): Promise<number> {
    const sessionContext = await this.ensureTestSession();
    const body: ActivateWorkOrderRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      workOrderNumber: workOrder,
      serialNumber: -1,
      serialNumberPos: -1,
      processLayer: MERGE_PROCESS_LAYER,
      flag: 1
    };
    const response = await this.postTest<MergeActionResponse>('trActivateWorkOrder', body);
    return response?.result?.return_value ?? -1;
  }

  /**
   * Registers the PRODUCT LABEL on the activated work order. partNumber and
   * bomVersion are the literal "-1" strings from the MPA reference JS; the
   * empty serialNumberArray is intentional — PCBs are attached by the later
   * verify + merge steps, not here. A -206 result is handled by the caller
   * (remove stale label + re-assign), not inside this method.
   */
  async mergeAssignMasterLabel(workOrder: string, productLabel: string): Promise<number> {
    const sessionContext = await this.ensureTestSession();
    const body: MergeAssignMasterRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      workOrderNumber: workOrder,
      partNumber: '-1',
      bomVersion: '-1',
      serialNumberRef: productLabel,
      serialNumberRefPos: -1,
      processLayer: MERGE_PROCESS_LAYER,
      serialNumberArray: [],
      activateWorkOrder: 1
    };
    const response = await this.postTest<MergeActionResponse>(
      'trAssignSerialNumberForProductOrWorkOrder',
      body
    );
    return response?.result?.return_value ?? -1;
  }

  /**
   * trRemoveSerialNumberFromOrder — TEST iTAC only. Called ONLY in the assign
   * step's -206 recovery: a stale PRODUCT LABEL left on the work order from a
   * previous run must be removed before the label can be assigned again.
   * Only a SERIAL_NUMBER key is sent — the reference call carries no
   * workOrderNumber, so neither do we.
   */
  async mergeRemoveSerialNumber(productLabel: string): Promise<number> {
    const sessionContext = await this.ensureTestSession();
    const body: MergeRemoveRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      removeSerialNumberKeys: [
        { key: 'SERIAL_NUMBER', value: String(productLabel) }
      ]
    };
    const response = await this.postTest<MergeActionResponse>(
      'trRemoveSerialNumberFromOrder',
      body
    );
    return response?.result?.return_value ?? -1;
  }

  /**
   * trVerifyMerge — checks that a PCB has the preceding production step before
   * it may be merged into the master PRODUCT LABEL. checkMultiBoard=0 (single
   * board). No -112 special handling: every nonzero code simply stops the run.
   * 
   *  The difference between mode 0 and 2 and between 1 and 3 is that in mode 2 
   * and 3 the state of work steps without obligatory confirmation is also taken 
   * into consideration during the mounting check! For all modes, either all or 
   * only the current work step is checked; this is controlled using station parameter code no.
   */
  async mergeVerify(masterLabel: string, pcbSerial: string): Promise<number> {
    const sessionContext = await this.ensureTestSession();
    const body: MergeVerifyRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      serialNumberSlave: pcbSerial,
      serialNumberSlavePos: -1,
      serialNumberMaster: masterLabel,
      serialNumberMasterPos: -1,
      checkMultiBoard: 0
    };
    const response = await this.postTest<MergeActionResponse>('trVerifyMerge', body);
    return response?.result?.return_value ?? -1;
  }

  /** trMergeParts — attaches one PCB to the master PRODUCT LABEL. */
  async mergeParts(masterLabel: string, pcbSerial: string): Promise<number> {
    const sessionContext = await this.ensureTestSession();
    const body: MergePartsRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      processLayer: MERGE_PROCESS_LAYER,
      duplicateSerialNumber: 0,
      serialNumberMaster: masterLabel,
      serialNumberMasterPos: -1,
      serialNumberSlave: pcbSerial,
      serialNumberSlavePos: -1
    };
    const response = await this.postTest<MergeActionResponse>('trMergeParts', body);
    return response?.result?.return_value ?? -1;
  }

  /**
   * trUploadState — FINAL step, for the PRODUCT LABEL only (never for a PCB).
   * cycleTime=-1 (user decision). The three upload keys are declared with NO
   * values, matching the MPA reference call exactly.
   */
  async mergeUploadState(productLabel: string): Promise<number> {
    const sessionContext = await this.ensureTestSession();
    const body: MergeUploadStateRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      processLayer: MERGE_PROCESS_LAYER,
      serialNumberRef: productLabel,
      serialNumberRefPos: -1,
      serialNumberState: 0,
      duplicateSerialNumber: 0,
      bookDate: -1,
      cycleTime: -1,
      serialNumberUploadKeys: ['ERROR_CODE', 'SERIAL_NUMBER', 'SERIAL_NUMBER_STATE']
    };
    const response = await this.postTest<MergeActionResponse>('trUploadState', body);
    return response?.result?.return_value ?? -1;
  }

  /**
   * Runs the complete MPA merge flow and returns ONE result row per executed
   * action for the UI table.
   *
   * Order (user-confirmed; German PCB branch and the -112 special case are
   * deliberately NOT implemented):
   *   Activate work order → Assign product label →
   *   for each slave PCB (count from BOM / ATTRIBUTE_1 = 1):
   *     Verify → Merge →
   *   Upload product label state.
   *
   * EXCEPTION — the assign step ONLY: a -206 ("serial number already assigned
   * to this work order") means a STALE label is left over from a previous run.
   * Per user decision it is NOT fatal: we remove the stale label
   * (trRemoveSerialNumberFromOrder) and re-assign, mirroring the MPA reference
   * JS. Every other step still stops the run on ANY nonzero return_value, so
   * the table shows exactly where the flow stopped.
   */
  async runMerge(params: MergeRunParams): Promise<MergeRunResult> {
    const steps: MergeStep[] = [];
    let index = 0;

    const stop = (): MergeRunResult => {
      // Skip the -206 probe: it is an expected "Retry" row, not the failure
      // that actually stopped the flow (which is the first REAL failure).
      const failed = steps.find((step) => !step.success && !step.retry);
      return { success: false, steps, failedStep: failed?.index ?? null };
    };

    interface StepOutcome {
      returnValue: number;
      success: boolean;
    }

    const runStep = async (
      action: string,
      description: string,
      subject: string,
      invoke: () => Promise<number>,
      options: { retryOn?: number[] } = {}
    ): Promise<StepOutcome> => {
      index += 1;
      let returnValue: number;
      try {
        returnValue = await invoke();
      } catch (error) {
        // A transport-level failure (network / HTTP) must also stop the flow,
        // and is shown in the same table as a MES return code.
        steps.push({
          index,
          action,
          description,
          subject,
          returnValue: -1,
          success: false,
          errorText: error instanceof Error ? error.message : String(error)
        });
        return { returnValue: -1, success: false };
      }

      const success = returnValue === 0;
      let errorText = '';
      if (!success) {
        // MES error text is a nice-to-have; a failed lookup must not mask the
        // original return code. The -206 probe gets a clearer UI label too.
        try {
          errorText = await this.getErrorTextTest(returnValue);
        } catch {
          errorText = `Unknown error (${returnValue})`;
        }
      }

      const isRetry = options.retryOn?.includes(returnValue) ?? false;
      steps.push({
        index,
        action,
        description: isRetry ? `${description} (already assigned — retry)` : description,
        subject,
        returnValue,
        success,
        errorText,
        ...(isRetry ? { retry: true } : {})
      });
      return { returnValue, success };
    };

    if (!(await runStep('trActivateWorkOrder', 'Activate work order', params.workOrder,
      () => this.mergeActivateWorkOrder(params.workOrder))).success) {
      return stop();
    }

    // Assign step — the ONLY step that tolerates a nonzero code (-206).
    const assign = await runStep(
      'trAssignSerialNumberForProductOrWorkOrder',
      'Assign product label',
      params.productLabel,
      () => this.mergeAssignMasterLabel(params.workOrder, params.productLabel),
      { retryOn: [-206] }
    );
    if (!assign.success) {
      if (assign.returnValue === -206) {
        // Stale label from a prior run: clear it, then assign again.
        if (!(await runStep('trRemoveSerialNumberFromOrder', 'Remove stale label assignment',
          params.productLabel,
          () => this.mergeRemoveSerialNumber(params.productLabel))).success) {
          return stop();
        }
        if (!(await runStep('trAssignSerialNumberForProductOrWorkOrder',
          'Re-assign product label after cleanup',
          params.productLabel,
          () => this.mergeAssignMasterLabel(params.workOrder, params.productLabel))).success) {
          return stop();
        }
      } else {
        return stop();
      }
    }

    // Each slave PCB is verified then merged, in scan order. Count and order
    // are driven by the dynamic field list (BOM / ATTRIBUTE_1 = 1).
    // Any non-zero code on either step stops the whole run.
    const pcbs = params.pcbSerials
      .map((serial) => String(serial).trim())
      .filter((serial) => serial !== '');
    for (let i = 0; i < pcbs.length; i++) {
      const serial = pcbs[i];
      const label = `${i + 1}${ordinalSuffix(i + 1)} PCB`;
      if (!(await runStep('trVerifyMerge', `Verify ${label}`, serial,
        () => this.mergeVerify(params.productLabel, serial))).success) {
        return stop();
      }
      if (!(await runStep('trMergeParts', `Merge ${label}`, serial,
        () => this.mergeParts(params.productLabel, serial))).success) {
        return stop();
      }
    }
    if (!(await runStep('trUploadState', 'Upload product label state', params.productLabel,
      () => this.mergeUploadState(params.productLabel))).success) {
      return stop();
    }

    return { success: true, steps, failedStep: null };
  }

  /**
   * trGetSerialNumberBySerialNumberRef's member array arrives in three shapes;
   * handle all so a server-side change cannot silently blank the table:
   *  - objects with camelCase keys (REST test tool print format)
   *  - objects with UPPER_SNAKE keys (what some actions return as raw JSON)
   *  - a flat array in serialNumber / serialNumberPos / serialNumberOld order
   */
  private toSerialByRefRows(values: unknown[]): SerialByRefRow[] {
    const rows: SerialByRefRow[] = [];

    for (const value of values) {
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        const cell = value as Record<string, unknown>;
        rows.push({
          serialNumber: String(cell['serialNumber'] ?? cell['SERIAL_NUMBER'] ?? ''),
          serialNumberPos: Number(cell['serialNumberPos'] ?? cell['SERIAL_NUMBER_POS'] ?? 0),
          serialNumberOld: String(cell['serialNumberOld'] ?? cell['SERIAL_NUMBER_OLD'] ?? '')
        });
      }
    }

    // Flat-array fallback only if no object rows were found.
    if (rows.length === 0 && values.length >= 2) {
      for (let i = 0; i < values.length; i += 3) {
        rows.push({
          serialNumber: String(values[i] ?? ''),
          serialNumberPos: Number(values[i + 1] ?? 0),
          serialNumberOld: String(values[i + 2] ?? '')
        });
      }
    }

    return rows;
  }

  /** Queries serial-number history (legacy: trGetSerialNumberHistoryDataItacLocal). */
  async getSerialHistory(serialNumber: string): Promise<SerialHistoryResult> {
    const sessionId = await this.ensureSession();

    const body: SerialHistoryRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      // Tied to the plant's login station on purpose (confirmed for all three
      // plants, 2026-11: 0480 / 0530 / 0002 alike). The serial number is
      // unique within the iTAC instance; the station here only anchors the
      // call to a machine that exists at that site.
      stationNumber: this.plantContext.plant().loginStationNumber,
      serialNumber,
      serialNumberPos: -1,
      processLayer: 1,
      desolvingSerialNumber: 0,
      desolvingLevel: 0,
      bookingResultKeys: [...SERIAL_BOOKING_REQUEST_KEYS],
      // Legacy block, deliberately empty: the API answers with 0 keys for it on
      // the serials checked (2026-11), so asking for its fields only cost
      // bandwidth. The Failure Data table is built from the slip block below.
      failureDataResultKeys: [],
      failureSlipDataResultKeys: [...SERIAL_SLIP_KEYS],
      measureDataResultKeys: [...SERIAL_MEASURE_KEYS]
    };

    const response = await this.post<SerialHistoryResponse>('trGetSerialNumberHistoryData', body);
    const result = response?.result;

    return {
      returnValue: result?.return_value ?? -1,
      partNumber: result?.partNumber ?? '',
      partDesc: result?.partDesc ?? '',
      workOrderNumber: result?.workOrderNumber ?? '',
      quantity: String(result?.quantity ?? ''),
      bookingRows: this.toMatrix(result?.bookingResultValues ?? [], SERIAL_BOOKING_REQUEST_KEYS.length),
      // One row per failure note. See toSlipMatrix: the live payload is FLAT
      // (one group of SERIAL_SLIP_KEYS.length values per slip), but a nested
      // object payload is read by key so a wrong shape cannot shift columns.
      failureSlips: this.toSlipMatrix(result?.failureSlipDataResultValues ?? []),
      measureRows: this.toMatrix(result?.measureDataResultValues ?? [], SERIAL_MEASURE_KEYS.length)
    };
  }

  /**
   * Narrow trGetSerialNumberHistoryData call behind the Booking History
   * Repair popup. Uses the CLICKED ROW's numeric station number (not the
   * visible station description), asks for the five displayed fields plus three
   * hidden match fields (numeric station, work step number, BOOK_STATE).
   */
  async getRepairHistory(stationNumber: string, serialNumber: string): Promise<RepairHistoryResult> {
    const sessionId = await this.ensureSession();

    const body: SerialHistoryRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      stationNumber,
      serialNumber,
      serialNumberPos: -1,
      processLayer: 0,
      desolvingSerialNumber: 0,
      desolvingLevel: 0,
      bookingResultKeys: [...REPAIR_HISTORY_REQUEST_KEYS],
      failureDataResultKeys: [],
      failureSlipDataResultKeys: [],
      measureDataResultKeys: []
    };

    const response = await this.post<SerialHistoryResponse>('trGetSerialNumberHistoryData', body);
    const result = response?.result;

    return {
      returnValue: result?.return_value ?? -1,
      rows: this.toRepairHistoryRows(result?.bookingResultValues ?? []),
      workOrderNumber: result?.workOrderNumber ?? '',
      partNumber: result?.partNumber ?? '',
      partDesc: result?.partDesc ?? '',
      quantity: String(result?.quantity ?? '')
    };
  }

  /** Repair history arrives as objects, row arrays, or a flat cell array. */
  private toRepairHistoryRows(values: unknown[]): RepairHistoryRow[] {
    const cell = (value: unknown): string =>
      value === undefined || value === null ? '' : String(value).trim();
    const fromObject = (row: Record<string, unknown>): RepairHistoryRow => ({
      bookReference: cell(row['BOOK_REFERENCE']),
      processLayer: cell(row['PROCESS_LAYER']),
      sequence: cell(row['SEQUENCE_NUMBER']),
      station: cell(row['STATION_DESC']),
      workstep: cell(row['WORKSTEP_DESC']),
      stationNumber: cell(row['STATION_NUMBER']),
      workstepNumber: cell(row['WORKSTEP_NUMBER']),
      bookState: cell(row['BOOK_STATE'])
    });
    const fromArray = (row: unknown[]): RepairHistoryRow =>
      fromObject({
        BOOK_REFERENCE: row[0],
        PROCESS_LAYER: row[1],
        SEQUENCE_NUMBER: row[2],
        STATION_DESC: row[3],
        WORKSTEP_DESC: row[4],
        STATION_NUMBER: row[5],
        WORKSTEP_NUMBER: row[6],
        BOOK_STATE: row[7]
      });

    if (values.length === 0) {
      return [];
    }
    if (values.every((value) => typeof value === 'object' && value !== null && !Array.isArray(value))) {
      return (values as Record<string, unknown>[]).map(fromObject);
    }
    if (values.every((value) => Array.isArray(value))) {
      return (values as unknown[][]).map(fromArray);
    }
    return this.toMatrix(values as (string | number)[], REPAIR_HISTORY_REQUEST_KEYS.length).map(fromArray);
  }

  /**
   * Panel membership (trGetSerialNumberBySerialNumberRef): which sub-PCBs
   * share the panel that `serialNumberRef` belongs to.
   *
   * Quirk confirmed against the live API (2026-11-12): passing a NON-reference
   * serial (any member PCB) returns return_value -203 'Serial number is not a
   * reference serial number' — but the full member array comes back anyway.
   * So the caller must key off members.length, not return_value: only an
   * empty array means "nothing found". Position 1 IS the panel reference.
   */
  async getPanelMembers(serialNumberRef: string): Promise<PanelMembersResult> {
    const sessionId = await this.ensureSession();

    const body: PanelMemberRefRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      stationNumber: this.plantContext.plant().loginStationNumber,
      serialNumberRef,
      serialNumberRefPos: -1
    };

    const response = await this.post<PanelMemberRefResponse>('trGetSerialNumberBySerialNumberRef', body);
    const result = response?.result;

    const members = (result?.serialNumberArray ?? []).map((entry) => ({
      serialNumber: String(entry?.serialNumber ?? ''),
      serialNumberPos: Number(entry?.serialNumberPos ?? 0)
    }));

    return { returnValue: result?.return_value ?? -1, members };
  }

  /**
   * Per-PCB route history for the Panel Info table — same action as
   * getSerialHistory but with the narrow PANEL_HISTORY_KEYS booking set and
   * NO failure/measure data (the panel view only needs pass/fail + where).
   * Callers fire one of these per member concurrently.
   */
  async getPanelPcbHistory(serialNumber: string): Promise<PanelPcbHistoryResult> {
    const sessionId = await this.ensureSession();

    const body: SerialHistoryRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      stationNumber: this.plantContext.plant().loginStationNumber,
      serialNumber,
      serialNumberPos: -1,
      processLayer: 1,
      desolvingSerialNumber: 0,
      desolvingLevel: 0,
      bookingResultKeys: [...PANEL_HISTORY_KEYS],
      failureDataResultKeys: [],
      failureSlipDataResultKeys: [],
      measureDataResultKeys: []
    };

    const response = await this.post<SerialHistoryResponse>('trGetSerialNumberHistoryData', body);
    const result = response?.result;

    return {
      returnValue: result?.return_value ?? -1,
      partNumber: result?.partNumber ?? '',
      partDesc: result?.partDesc ?? '',
      workOrderNumber: result?.workOrderNumber ?? '',
      quantity: String(result?.quantity ?? ''),
      bookingRows: this.toMatrix(result?.bookingResultValues ?? [], PANEL_HISTORY_KEYS.length)
    };
  }

  /**
   * NEXT production step for a serial at a station (trGetNextProductionStep).
   * One call serves two places:
   *  - Panel Info's Workstep Description column (rows[0].WORKSTEP_DESC);
   *  - the serial-number detail popup (all `ProductionStepRow` fields).
   *
   * The station is the row's own STATION_NUMBER from the booking history (the
   * same value the Station column shows) and serialNumberPos stays -1; the
   * remaining flags are fixed at 0 as confirmed against the live API. A row
   * whose lookup fails is shown as '—' by the caller — a failed lookup must
   * never take the whole panel table down with it.
   */
  async getNextProductionStep(stationNumber: string, serialNumber: string): Promise<NextProductionStepResult> {
    const sessionId = await this.ensureSession();

    const body: NextProductionStepRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      stationNumber,
      serialNumber,
      serialNumberPos: -1,
      functionMode: 0,
      stateCheck: 0,
      confirmFlag: 0,
      productionStepResultKeys: [...PRODUCTION_STEP_RESULT_KEYS]
    };

    const response = await this.post<NextProductionStepResponse>('trGetNextProductionStep', body);
    const result = response?.result;
    const rows = this.toProductionStepRows(result?.productionStepResultValues ?? []);

    return {
      returnValue: result?.return_value ?? -1,
      workstepDesc: rows[0]?.WORKSTEP_DESC ?? '',
      rows
    };
  }

  /**
   * trGetNextProductionStep payload shapes:
   *  - objects keyed by PRODUCTION_STEP_RESULT_KEYS (the REST test tool view);
   *  - row arrays in the same key order;
   *  - a flat primitive array (legacy single-key shape: ["IC Тест"]).
   * All three are normalised to the SAME row shape so the table and popup
   * never depend on which representation the server chose today.
   */
  private toProductionStepRows(values: unknown[]): ProductionStepRow[] {
    const rows: ProductionStepRow[] = [];

    for (const value of values) {
      if (Array.isArray(value)) {
        rows.push(this.productionStepRowFromArray(value));
      } else if (typeof value === 'object' && value !== null) {
        rows.push(this.productionStepRowFromObject(value as Record<string, unknown>));
      }
    }

    if (rows.length === 0 && values.length > 0) {
      const width = PRODUCTION_STEP_RESULT_KEYS.length;
      const primitivesOnly = values.every(
        (value) => value === null || value === undefined || typeof value === 'string' || typeof value === 'number'
      );

      // Older single-key responses carry ONE bare value. Keep them readable
      // instead of mislabelling the value as ERP_GROUP_DESC.
      if (primitivesOnly && values.length < width) {
        const row = this.emptyProductionStepRow();
        row.WORKSTEP_DESC = this.productionStepCell(values[0]);
        rows.push(row);
      } else {
        for (let i = 0; i < values.length; i += width) {
          rows.push(this.productionStepRowFromArray(values.slice(i, i + width)));
        }
      }
    }

    return rows;
  }

  private productionStepRowFromObject(cell: Record<string, unknown>): ProductionStepRow {
    const row = this.emptyProductionStepRow();
    for (const key of PRODUCTION_STEP_RESULT_KEYS) {
      row[key] = this.productionStepCell(cell[key]);
    }
    return row;
  }

  private productionStepRowFromArray(values: unknown[]): ProductionStepRow {
    const row = this.emptyProductionStepRow();
    PRODUCTION_STEP_RESULT_KEYS.forEach((key, index) => {
      row[key] = this.productionStepCell(values[index]);
    });
    return row;
  }

  private emptyProductionStepRow(): ProductionStepRow {
    return PRODUCTION_STEP_RESULT_KEYS.reduce((row, key) => {
      row[key] = '';
      return row;
    }, {} as ProductionStepRow);
  }

  private productionStepCell(value: unknown): string {
    return value === undefined || value === null ? '' : String(value).trim();
  }

  /** Activates a work order (legacy: trActivateWorkOrder / handleActivateWorkOrder). */
  async activateWorkOrder(stationKey: string, workOrderNumber: string, processLayer: number): Promise<number> {
    const sessionId = await this.ensureSession();
    const plantId = this.plantContext.plant().id;
    const stationNumber = getWorkOrderStationMap(plantId)[stationKey];

    if (!stationNumber) {
      throw new Error(`Invalid station "${stationKey}" for plant ${plantId}`);
    }

    const body: ActivateWorkOrderRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      stationNumber,
      workOrderNumber,
      serialNumber: -1,
      serialNumberPos: -1,
      processLayer,
      flag: 1
    };

    const response = await this.post<ActivateWorkOrderResponse>('trActivateWorkOrder', body);
    return response?.result?.return_value ?? -1;
  }

  /** Invokes a generic customFunction (legacy: customFunction / customFunctionPrinter). */
  async callCustomFunction(methodName: string, inArgs: (string | number)[]): Promise<CustomFunctionResponse['result']> {
    const sessionId = await this.ensureSession();
    const body: CustomFunctionRequestBody = {
      sessionContext: { sessionId, persId: '0', locale: this.plantContext.plant().locale },
      methodName,
      inArgs
    };

    const response = await this.post<CustomFunctionResponse>('customFunction', body);
    return response?.result ?? { return_value: -1, outArgs: [] };
  }

  /** Ensures a sessionId exists, sharing one login across concurrent callers. */
  private async ensureSession(): Promise<string> {
    this.ensureSessionPlant();

    if (this.sessionId) {
      return this.sessionId;
    }

    if (!this.loginInFlight) {
      this.loginInFlight = this.login().finally(() => {
        this.loginInFlight = null;
      });
    }

    return this.loginInFlight;
  }

  /**
   * Logs in to the TEST iTAC. Same body shape as login(), but POSTed to
   * TEST_BASE_URL with the test station. It never touches `sessionId` or
   * `sessionPlantId` — the plant sessions stay untouched.
   */
  private async loginTest(): Promise<TestSessionContext> {
    const body: RegLoginRequestBody = {
      sessionValidationStruct: {
        stationNumber: TEST_LOGIN_STATION,
        stationPassword: '',
        user: '',
        password: '',
        client: '01',
        registrationType: 'S',
        systemIdentifier: 'RESTcallTest(extern)'
      }
    };

    const response = await this.postTest<RegLoginResponse>('regLogin', body);
    const issued = response?.result?.sessionContext;
    const sessionId = issued?.sessionId;

    if (!sessionId) {
      throw new Error('Login failed: TEST iTAC did not return a sessionId.');
    }

    // TAKE the persId/locale from regLogin's response — do NOT hardcode them.
    // This station issued persId=0 / locale=en_IE; sending 6 / en_EN would
    // fail every call with -3 "Session is invalid".
    const context: TestSessionContext = {
      sessionId: String(sessionId),
      persId: String(issued?.persId ?? '0'),
      locale: String(issued?.locale ?? 'en_EN')
    };

    this.testSessionContext = context;
    localStorage.setItem(TEST_SESSION_KEY, JSON.stringify(context));
    return context;
  }

  /** Mirrors ensureSession(): one test login shared by the whole serial batch. */
  private async ensureTestSession(): Promise<TestSessionContext> {
    if (this.testSessionContext) {
      return this.testSessionContext;
    }

    if (!this.testLoginInFlight) {
      this.testLoginInFlight = this.loginTest().finally(() => {
        this.testLoginInFlight = null;
      });
    }

    return this.testLoginInFlight;
  }

  /**
   * Drops a cached TEST session after iTAC reports -3 "Session is invalid"
   * and logs in again. Used by the per-part lookup loop so a session that
   * expires mid-resolve does not fail the whole work order.
   */
  private async refreshTestSession(): Promise<TestSessionContext> {
    if (this.testLoginInFlight) {
      return this.testLoginInFlight;
    }

    this.testSessionContext = null;
    localStorage.removeItem(TEST_SESSION_KEY);
    this.testLoginInFlight = this.loginTest().finally(() => {
      this.testLoginInFlight = null;
    });
    return this.testLoginInFlight;
  }

  /**
   * Swaps the cached session when the plant changed.
   *
   * A sessionId is only valid on the iTAC instance that issued it, so reusing
   * Jinan's id against Sofia's endpoint would fail every call with an opaque
   * "session invalid" — or, worse, succeed against the wrong database if the
   * session ids happen to collide. Cheaper to log in again.
   */
  private ensureSessionPlant(): void {
    const plantId = this.plantContext.plant().id;

    if (this.sessionPlantId === plantId) {
      return;
    }

    this.sessionPlantId = plantId;
    this.sessionId = localStorage.getItem(this.sessionKey(plantId));
  }

  /**
   * Per-plant storage key.
   *
   * Namespaced, not global: a single shared key would let a session obtained
   * from Jinan be handed to Sofia on the next page load (sessions outlive the
   * tab), which fails confusingly at the API layer instead of the login layer.
   */
  private sessionKey(plantId: string): string {
    return `${SESSION_KEY_PREFIX}:${plantId}`;
  }

  /** Single entry point for POST requests. */
  private post<T>(action: string, body: unknown): Promise<T> {
    const url = `${this.plantContext.plant().itacBaseUrl}/${action}`;
    return firstValueFrom(this.http.post<T>(url, body));
  }

  /**
   * TEST-system POST. Manual Booking is only ever allowed to use this path —
   * no plant baseUrl can be passed in, so a write can never reach live data.
   */
  private postTest<T>(action: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.post<T>(`${TEST_BASE_URL}/${action}`, body));
  }

  /** Splits a flat iTAC array into a 2D table with a fixed width. */
  private toMatrix(values: (string | number)[], width: number): string[][] {
    const rows: string[][] = [];
    for (let i = 0; i < values.length; i += width) {
      rows.push(values.slice(i, i + width).map(String));
    }
    return rows;
  }

  /**
   * Failure-note block → one string row per slip, SERIAL_SLIP_KEYS wide.
   *
   * The live payload is FLAT: 7 consecutive values per slip, in
   * SERIAL_SLIP_KEYS order, so slicing by that width is what turns it into
   * rows. The REST test tool prints the same data as
   * `.failureSlipDataResultValues[0].INFO=…`, which is easy to mistake for the
   * real JSON shape, so two other shapes are tolerated as well:
   *   - an array of row arrays → used as-is;
   *   - an array of objects → read BY KEY, so a nested payload can never
   *     silently shift every column (the failure mode that matters here: a
   *     single misordered key would put INFO into Station).
   * An empty block yields no rows, never one empty row.
   */
  private toSlipMatrix(values: unknown[]): string[][] {
    const toCell = (cell: unknown): string => (cell === undefined || cell === null ? '' : String(cell));

    if (values.length === 0) {
      return [];
    }

    if (values.every((value) => Array.isArray(value))) {
      return (values as unknown[][]).map((row) => row.map(toCell));
    }

    if (values.every((value) => typeof value === 'object' && value !== null)) {
      return (values as Record<string, unknown>[]).map((row) =>
        SERIAL_SLIP_KEYS.map((key) => toCell(row[key]))
      );
    }

    return this.toMatrix(values as (string | number)[], SERIAL_SLIP_KEYS.length);
  }

  /**
   * iTAC numeric fields arrive as strings ("100.0"). Anything the platform cannot
   * parse (missing index, empty cell, garbage) becomes 0 rather than NaN, so the
   * UI never renders "NaN%" or breaks a toFixed() call.
   */
  private toNumber(value: unknown): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
}
