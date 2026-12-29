import { Injectable, inject } from '@angular/core';
import { ItacHttpService } from './itac-http.service';
import {
  ActivateWorkOrderRequestBody,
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
} from '../models/itac.models';
import { ItacErrorService } from './itac-error.service';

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
@Injectable({ providedIn: 'root' })
export class MergeWorkflowService {
  private readonly http = inject(ItacHttpService);
  private readonly errors = inject(ItacErrorService);

  async mergeActivateWorkOrder(workOrder: string): Promise<number> {
    const sessionContext = await this.http.testSession();
    const body: ActivateWorkOrderRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      workOrderNumber: workOrder,
      serialNumber: -1,
      serialNumberPos: -1,
      processLayer: MERGE_PROCESS_LAYER,
      flag: 1
    };
    const response = await this.http.postTest<MergeActionResponse>('trActivateWorkOrder', body);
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
    const sessionContext = await this.http.testSession();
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
    const response = await this.http.postTest<MergeActionResponse>(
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
    const sessionContext = await this.http.testSession();
    const body: MergeRemoveRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      removeSerialNumberKeys: [
        { key: 'SERIAL_NUMBER', value: String(productLabel) }
      ]
    };
    const response = await this.http.postTest<MergeActionResponse>(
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
    const sessionContext = await this.http.testSession();
    const body: MergeVerifyRequestBody = {
      sessionContext,
      stationNumber: MERGE_STATION_NUMBER,
      serialNumberSlave: pcbSerial,
      serialNumberSlavePos: -1,
      serialNumberMaster: masterLabel,
      serialNumberMasterPos: -1,
      checkMultiBoard: 0
    };
    const response = await this.http.postTest<MergeActionResponse>('trVerifyMerge', body);
    return response?.result?.return_value ?? -1;
  }

  /** trMergeParts — attaches one PCB to the master PRODUCT LABEL. */
  async mergeParts(masterLabel: string, pcbSerial: string): Promise<number> {
    const sessionContext = await this.http.testSession();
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
    const response = await this.http.postTest<MergeActionResponse>('trMergeParts', body);
    return response?.result?.return_value ?? -1;
  }

  /**
   * trUploadState — FINAL step, for the PRODUCT LABEL only (never for a PCB).
   * cycleTime=-1 (user decision). The three upload keys are declared with NO
   * values, matching the MPA reference call exactly.
   */
  async mergeUploadState(productLabel: string): Promise<number> {
    const sessionContext = await this.http.testSession();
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
    const response = await this.http.postTest<MergeActionResponse>('trUploadState', body);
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
          errorText = await this.errors.getErrorTextTest(returnValue);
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
}
