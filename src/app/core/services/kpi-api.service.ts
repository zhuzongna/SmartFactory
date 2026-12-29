import { Injectable, inject } from '@angular/core';
import { ItacHttpService } from './itac-http.service';
import {
  CONDITION_RESULT_KEYS,
  KPI_INDEX,
  KPI_RESULT_KEYS,
  KpiRequestBody,
  KpiResponse,
  KpiResult,
  STATION_PRODUCT_KEYS,
  StationConditionRequestBody,
  StationConditionResponse,
  StationProduct,
  StationSettingsRequestBody,
  StationSettingsResponse,
} from '../models/itac.models';
import { toMatrix } from './itac-matrix';


@Injectable({ providedIn: 'root' })
export class KpiApiService {
  private readonly http = inject(ItacHttpService);

  /** Fetches KPI data for a station and time range. */
  async getKpi(stationNumber: string, fromDate: number, toDate: number): Promise<KpiResult> {
    const session = await this.http.plantSession();

    const body: KpiRequestBody = {
      sessionContext: session.sessionContext,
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

    const response = await this.http.post<KpiResponse>(session, 'mdcGetKeyPerformanceIndicators', body);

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
    const session = await this.http.plantSession();

    const body: StationSettingsRequestBody = {
      sessionContext: session.sessionContext,
      stationNumber,
      stationMultiSettingsResultKeys: [...STATION_PRODUCT_KEYS]
    };

    const response = await this.http.post<StationSettingsResponse>(session, 'trGetMultiStationSettings', body);

    const rawReturn: unknown = response?.result?.return_value;
    const returnValue = rawReturn === undefined || rawReturn === null ? -1 : Number(rawReturn);
    if (returnValue !== 0) {
      throw new Error(`iTAC returned error code: ${String(rawReturn)}`);
    }

    const values = response?.result?.stationMultiSettingsResultValues ?? [];
    const row = toMatrix(values, STATION_PRODUCT_KEYS.length)[0];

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

    const session = await this.http.plantSession();

    const body: StationConditionRequestBody = {
      sessionContext: session.sessionContext,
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

    const response = await this.http.post<StationConditionResponse>(session, 'mdcGetStationConditionsByFilter', body);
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
