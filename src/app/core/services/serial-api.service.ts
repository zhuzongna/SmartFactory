import { Injectable, inject } from '@angular/core';
import { ItacHttpService } from './itac-http.service';
import {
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
  REPAIR_HISTORY_REQUEST_KEYS,
  RepairHistoryResult,
  RepairHistoryRow,
  SERIAL_BOOKING_REQUEST_KEYS,
  SERIAL_MEASURE_KEYS,
  SERIAL_SLIP_KEYS,
  SerialHistoryRequestBody,
  SerialHistoryResponse,
  SerialHistoryResult,
} from '../models/itac.models';
import { toMatrix } from './itac-matrix';


@Injectable({ providedIn: 'root' })
export class SerialApiService {
  private readonly http = inject(ItacHttpService);

  /** Queries serial-number history (legacy: trGetSerialNumberHistoryDataItacLocal). */
  async getSerialHistory(serialNumber: string): Promise<SerialHistoryResult> {
    const session = await this.http.plantSession();

    const body: SerialHistoryRequestBody = {
      sessionContext: session.sessionContext,
      // Tied to the plant's login station on purpose (confirmed for all three
      // plants, 2026-11: 0480 / 0530 / 0002 alike). The serial number is
      // unique within the iTAC instance; the station here only anchors the
      // call to a machine that exists at that site.
      stationNumber: session.target.plant.loginStationNumber,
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

    const response = await this.http.post<SerialHistoryResponse>(session, 'trGetSerialNumberHistoryData', body);
    const result = response?.result;

    return {
      returnValue: result?.return_value ?? -1,
      partNumber: result?.partNumber ?? '',
      partDesc: result?.partDesc ?? '',
      workOrderNumber: result?.workOrderNumber ?? '',
      quantity: String(result?.quantity ?? ''),
      bookingRows: toMatrix(result?.bookingResultValues ?? [], SERIAL_BOOKING_REQUEST_KEYS.length),
      // One row per failure note. See toSlipMatrix: the live payload is FLAT
      // (one group of SERIAL_SLIP_KEYS.length values per slip), but a nested
      // object payload is read by key so a wrong shape cannot shift columns.
      failureSlips: this.toSlipMatrix(result?.failureSlipDataResultValues ?? []),
      measureRows: toMatrix(result?.measureDataResultValues ?? [], SERIAL_MEASURE_KEYS.length)
    };
  }

  /**
   * Narrow trGetSerialNumberHistoryData call behind the Booking History
   * Repair popup. Uses the CLICKED ROW's numeric station number (not the
   * visible station description), asks for the five displayed fields plus three
   * hidden match fields (numeric station, work step number, BOOK_STATE).
   */
  async getRepairHistory(stationNumber: string, serialNumber: string): Promise<RepairHistoryResult> {
    const session = await this.http.plantSession();

    const body: SerialHistoryRequestBody = {
      sessionContext: session.sessionContext,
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

    const response = await this.http.post<SerialHistoryResponse>(session, 'trGetSerialNumberHistoryData', body);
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
    return toMatrix(values as (string | number)[], REPAIR_HISTORY_REQUEST_KEYS.length).map(fromArray);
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
    const session = await this.http.plantSession();

    const body: PanelMemberRefRequestBody = {
      sessionContext: session.sessionContext,
      stationNumber: session.target.plant.loginStationNumber,
      serialNumberRef,
      serialNumberRefPos: -1
    };

    const response = await this.http.post<PanelMemberRefResponse>(session, 'trGetSerialNumberBySerialNumberRef', body);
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
  async getPanelPcbHistory(serialNumber: string, target = this.http.requirePlant()): Promise<PanelPcbHistoryResult> {
    const session = await this.http.plantSession(target);

    const body: SerialHistoryRequestBody = {
      sessionContext: session.sessionContext,
      stationNumber: session.target.plant.loginStationNumber,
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

    const response = await this.http.post<SerialHistoryResponse>(session, 'trGetSerialNumberHistoryData', body);
    const result = response?.result;

    return {
      returnValue: result?.return_value ?? -1,
      partNumber: result?.partNumber ?? '',
      partDesc: result?.partDesc ?? '',
      workOrderNumber: result?.workOrderNumber ?? '',
      quantity: String(result?.quantity ?? ''),
      bookingRows: toMatrix(result?.bookingResultValues ?? [], PANEL_HISTORY_KEYS.length)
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
  async getNextProductionStep(stationNumber: string, serialNumber: string, target = this.http.requirePlant()): Promise<NextProductionStepResult> {
    const session = await this.http.plantSession(target);

    const body: NextProductionStepRequestBody = {
      sessionContext: session.sessionContext,
      stationNumber,
      serialNumber,
      serialNumberPos: -1,
      functionMode: 0,
      stateCheck: 0,
      confirmFlag: 0,
      productionStepResultKeys: [...PRODUCTION_STEP_RESULT_KEYS]
    };

    const response = await this.http.post<NextProductionStepResponse>(session, 'trGetNextProductionStep', body);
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

    return toMatrix(values as (string | number)[], SERIAL_SLIP_KEYS.length);
  }
}
