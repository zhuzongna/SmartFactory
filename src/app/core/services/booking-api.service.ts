import { Injectable, inject } from '@angular/core';
import { ItacHttpService } from './itac-http.service';
import {
  AssignMergeUploadParams,
  AssignMergeUploadRequestBody,
  AssignMergeUploadResponse,
  AssignMergeUploadResult,
  SERIAL_STATE_RESULT_KEYS,
  CheckStateParams,
  CheckStateRequestBody,
  CheckStateResponse,
  CheckStateResult,
  SerialStateRow,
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
} from '../models/itac.models';


@Injectable({ providedIn: 'root' })
export class BookingApiService {
  private readonly http = inject(ItacHttpService);

  /**
   * trUploadState — WRITES serial state, so this always goes to the TEST
   * system via /mes-test. Only the five operator fields come from the caller;
   * every other parameter is fixed to the reference call (2026-11-23).
   */
  async uploadState(params: UploadStateParams): Promise<UploadStateResult> {
    const sessionContext = await this.http.testSession();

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

    const response = await this.http.postTest<UploadStateResponse>('trUploadState', body);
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
    const sessionContext = await this.http.testSession();

    const body: CheckStateRequestBody = {
      sessionContext,
      stationNumber: params.stationNumber,
      processLayer: params.processLayer,
      checkMultiBoard: params.checkMultiBoard,
      serialNumber: params.serialNumber,
      serialNumberPos: -1,
      serialNumberStateResultKeys: [...SERIAL_STATE_RESULT_KEYS]
    };

    const response = await this.http.postTest<CheckStateResponse>('trCheckSerialNumberState', body);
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
    const sessionContext = await this.http.testSession();

    const body: SerialByRefRequestBody = {
      sessionContext,
      stationNumber: params.stationNumber,
      serialNumberRef: params.serialNumberRef,
      serialNumberRefPos: -1
    };

    const response = await this.http.postTest<SerialByRefResponse>('trGetSerialNumberBySerialNumberRef', body);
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
    const sessionContext = await this.http.testSession();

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

    const response = await this.http.postTest<AssignMergeUploadResponse>(
      'trAssignSerialNumberMergeAndUploadState',
      body
    );

    return {
      returnValue: response?.result?.return_value ?? -1
    };
  }

  /* ================= Merge Client (TEST-only MPA flow) ================= */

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
}
