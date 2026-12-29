import { Injectable, inject } from '@angular/core';
import { ItacHttpService } from './itac-http.service';
import {
  MERGE_STATION_NUMBER,
  BomDataRequestBody,
  BomDataResponse,
  BomDataFilterItem,
  PartDataRequestBody,
  PartDataResponse
} from '../models/itac.models';


@Injectable({ providedIn: 'root' })
export class BomApiService {
  private readonly http = inject(ItacHttpService);

  /**
   * Step 1 of dynamic PCB count: read the work order's BOM on the TEST iTAC
   * and return its DISTINCT PART_NUMBER list. The filter is exactly the one
   * the operator's reference call used — WORKORDER_NUMBER only — and only
   * PART_NUMBER is requested back. Distinct() guards against a construction
   * BOM listing the same part at several mounting places.
   */
  async getBomPartNumbers(workOrder: string): Promise<string[]> {
    const sessionContext = await this.http.testSession();
    const filter: BomDataFilterItem[] = [
      { key: 'WORKORDER_NUMBER', value: workOrder.trim() }
    ];
    const body: BomDataRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      bomDataFilter: filter,
      bomDataResultKeys: ['PART_NUMBER']
    };

    const response = await this.http.postTest<BomDataResponse>('mdataGetBomData', body);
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

      const sessionContext = await this.http.testSession();
      let response = await this.http.postTest<PartDataResponse>('mdataGetPartData', {
        sessionContext,
        stationNumber: MERGE_STATION_NUMBER,
        partFilter: [{ key: 'PART_NUMBER', value: partNumber }],
        partDataResultKeys: ['ATTRIBUTE_1']
      } as PartDataRequestBody);

      // A cached TEST session may expire between BOM lookup and the part loop.
      // -3 is the iTAC "Session is invalid" code: re-login once, retry this
      // part only, then surface the normal error if it still fails.
      if (response?.result?.return_value === -3) {
        const refreshed = await this.http.refreshTestSession();
        response = await this.http.postTest<PartDataResponse>('mdataGetPartData', {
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
}
