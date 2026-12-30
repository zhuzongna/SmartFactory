import { ItacErrorService } from '../../core/services/itac-error.service';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SerialApiService } from '../../core/services/serial-api.service';
import { PlantContextService } from '../../core/services/plant-context.service';
import { ToastService } from '../../core/ui/toast.service';
import {
  PANEL_HISTORY_KEYS,
  PanelMember,
  PanelPcbHistoryResult,
  PRODUCTION_STEP_RESULT_KEYS,
  ProductionStepKey,
  ProductionStepRow,
  REPAIR_HISTORY_KEYS,
  RepairHistoryResult,
  RepairHistoryRow,
  SERIAL_BOOKING_KEYS,
  SERIAL_BOOKING_REQUEST_KEYS,
  SERIAL_MEASURE_KEYS,
  SERIAL_SLIP_KEYS,
  SerialHistoryResult
} from '../../core/models/itac.models';
import { RepairStation, repairStationsForPlant } from '../../core/models/repair-stations';

/**
 * PROCESS_LAYER legend from the iTAC API description:
 * 0 = component side, 1 = soldering side, 2 = position independent.
 * Unknown values pass through unchanged — never invent a label.
 */
const PROCESS_LAYER_LABELS: Record<string, string> = {
  '0': 'component side',
  '1': 'soldering side',
  '2': 'position independent'
};

/** Operator-facing column names for the serial-number detail popup. */
const PRODUCTION_STEP_HEADER_LABELS: Record<ProductionStepKey, string> = {
  ERP_GROUP_DESC: 'ERP group',
  ERP_GROUP_NUMBER: 'ERP group no.',
  PROCESS_LAYER: 'Layer',
  SERIAL_NUMBER: 'Serial number',
  SERIAL_NUMBER_POS: 'Position',
  STATION_NUMBER: 'Station',
  WORKSTEP_DESC: 'Workstep description',
  WORKSTEP_NUMBER: 'Work step',
  WORKSTEP_STATE: 'Workstep state',
  WORKSTEP_STATION_STATE: 'Station state'
};

/** Column titles for the Repair popup's upper serial-history table. */
const REPAIR_HISTORY_HEADER_LABELS: Record<string, string> = {
  BOOK_REFERENCE: 'Book reference',
  PROCESS_LAYER: 'Layer',
  SEQUENCE_NUMBER: 'Sequence',
  STATION_DESC: 'Station',
  WORKSTEP_DESC: 'Work step'
};

/**
 * Friendly header names for the result tables; every key not listed keeps
 * its API name (e.g. WORKSTEP_NUMBER). Shared by all four tables —
 * STATION_DESC and SEQUENCE_NUMBER appear in both Booking and Measurements
 * and must read the same everywhere.
 */
const HEADER_LABELS: Record<string, string> = {
  MEASURE_FAIL_CODE: 'State',
  BOOK_STATE: 'State',
  BOOK_DATE: 'Date',
  SEQUENCE_NUMBER: 'Sequence',
  BOOKING_VALID: 'Valid',
  STATION_DESC: 'Station',
  PROCESS_LAYER: 'Layer',
  STATION_DIAG_DESC: 'Diagnosis station',
  WORKSTEP_NUMBER: 'Work step',
  MEASURE_NAME: 'Measurement name',
  MEASURE_VALUE: 'Measured value',
  NOMINAL: 'Nominal',
  COMP_NAME: 'Component',
  FAILURE_TYPE_CODE: 'Failure code',
  FAILURE_TYPE_DESC: 'Failure type',
  FAILURE_CAUSE_DESC: 'Description',
  STATION_NUMBER: 'Station',
  WORKSTEP_DESC: 'Workstep Description',
  UPPER_LIMIT: 'Limit'
};

/**
 * BOOK_STATE legend from the iTAC API description: 0 = pass, 1 = fail,
 * 2 = scrap, 3 = in process, 4 = invalid. Shown as a state chip — the
 * colour lives in the dot (stylesheet keys on `status`), word stays black.
 */
const BOOK_STATE_LABELS: Record<
  string,
  { text: string; status: 'pass' | 'fail' | 'scrap' | 'process' | 'invalid' }
> = {
  '0': { text: 'Pass', status: 'pass' },
  '1': { text: 'Failed', status: 'fail' },
  '2': { text: 'Scrap', status: 'scrap' },
  '3': { text: 'In process', status: 'process' },
  '4': { text: 'Invalid', status: 'invalid' }
};

/** One result-table cell as displayed: raw text plus an optional state chip. */
interface StatusCell {
  text: string;
  /** Mapped chip state (BOOK_STATE / MEASURE_FAIL_CODE); null shows raw text. */
  status: 'pass' | 'fail' | 'scrap' | 'process' | 'invalid' | null;
}

/** One Booking History display row plus the hidden data Repair needs. */
interface BookingRowView {
  /** Display columns only (SERIAL_BOOKING_KEYS order, without Repair). */
  cells: StatusCell[];
  /** True only for raw BOOK_STATE === 1 (Failed). */
  repairAllowed: boolean;
  /** Hidden numeric station used by the Repair popup API call. */
  stationNumber: string;
  /** Visible STATION_DESC, shown as context in the popup. */
  stationLabel: string;
  /** Visible WORKSTEP_NUMBER — the other half of the Repair match key. */
  workstepNumber: string;
  /** Hidden WORKSTEP_DESC — fallback when iTAC omits WORKSTEP_NUMBER. */
  workstepLabel: string;
}

/** Context of the currently open Repair popup. */
interface RepairContext {
  serialNumber: string;
  stationNumber: string;
  stationLabel: string;
  workstepNumber: string;
  workstepLabel: string;
}

/** Full next-step rows cached for one PCB's serial-number detail popup. */
interface PanelStepDetail {
  returnValue: number;
  rows: ProductionStepRow[];
  /** Request-level problem; negative return_value or a thrown API error. */
  error: string | null;
}

/**
 * One Panel Info row = ONE sub-PCB, aggregated from its booking history
 * (plan C). `state` is the chip for the whole PCB; `layer/station` point at
 * the step that state came from (the failing step, or the last one when
 * everything passed). `workstep` is NOT the history's step — it is the NEXT
 * production step (trGetNextProductionStep) looked up for that station, or
 * '—' when there is none / the lookup failed. `detail` keeps the full 10-field
 * result of that SAME call for the click-to-open popup.
 */
interface PanelRow {
  serialNumber: string;
  serialNumberPos: number;
  state: StatusCell;
  layer: string;
  station: string;
  /** NEXT production step (trGetNextProductionStep), not the booked step. */
  workstep: string;
  /** Non-null when this PCB's history query failed; the row still renders. */
  error: string | null;
  /** Full next-step result; null when no station / lookup was not possible. */
  detail: PanelStepDetail | null;
}

/** What the Panel Info card needs: panel metadata + one row per sub-PCB. */
interface PanelView {
  /** SerialNumberPos 1 — the panel reference (= first PCB's serial). */
  panelRef: string;
  /** The submitted serial may be a panel member or the reference itself. */
  serialNumber: string;
  partNumber: string;
  partDesc: string;
  workOrderNumber: string;
  quantity: string;
  rows: PanelRow[];
}

/**
 * One row of the Failure Data table = ONE failure note (slip) returned by
 * trGetSerialNumberHistoryData. Names are the operator-facing ones; the API
 * keys they come from live in SERIAL_SLIP_KEYS (see failureSlipRows).
 *
 * `info` keeps its internal newlines: the table shows a 2-line excerpt, the
 * View note popup shows the whole thing.
 */
interface FailureSlipRow {
  /** BOOK_DATE, already formatted as 'YYYY-MM-DD'. */
  bookDate: string;
  sequence: string;
  workstep: string;
  station: string;
  component: string;
  testStepName: string;
  /** INFO — the full multi-line diagnostic text, verbatim. */
  info: string;
}

/**
 * Check Serial Number — TWO pages served by this one component:
 *   /serial        → Execute page (info card + Booking History + …)
 *   /serial/panel  → Panel Info page (one aggregated row per sub-PCB)
 *
 * The two toolbar buttons JUMP between the pages (onExecute / onPanelInfo);
 * a jump lands on the other page, which then runs its own query from the
 * ?serial= in the URL (ngOnInit). Both route configs map to this class and
 * Angular recreates the instance per route config, so the active page is read
 * ONCE from the route config below and stays fixed for the instance's life.
 */
@Component({
  selector: 'app-serial-check',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './serial-check.component.html',
  styleUrl: './serial-check.component.scss',
  host: {
    // Esc closes either popup from anywhere on the page. Both methods are
    // no-ops when their popup is closed, so no guard is needed here.
    '(document:keydown.escape)': 'closePopups()'
  }
})
export class SerialCheckComponent implements OnInit {
  private readonly errors = inject(ItacErrorService);
  private readonly itac = inject(SerialApiService);
  private readonly toast = inject(ToastService);
  private readonly plantContext = inject(PlantContextService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private historyRequestId = 0;
  private lastSubmittedSerial = '';

  /** True on /serial/panel — see the class comment for why this is fixed. */
  readonly isPanelPage = this.route.snapshot.routeConfig?.path === 'serial/panel';

  readonly serialNumber = signal('');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<(SerialHistoryResult & { serialNumber: string }) | null>(null);

  /** Panel Info state — independent of the Execute result (each on its own page). */
  readonly panelLoading = signal(false);
  readonly panelError = signal<string | null>(null);
  readonly panelResult = signal<PanelView | null>(null);

  readonly bookingKeys = SERIAL_BOOKING_KEYS;
  readonly measureKeys = SERIAL_MEASURE_KEYS;

  /**
   * Failure note currently open in the View note popup; null = closed. Holds
   * the whole row, so the popup never re-derives anything from the table.
   */
  readonly activeSlip = signal<FailureSlipRow | null>(null);

  /**
   * Panel Info row whose serial-number detail popup is open; null = closed.
   * The row already carries the full next-step result, so opening is instant.
   */
  readonly activePanelRow = signal<PanelRow | null>(null);

  /** Column order for the next-step detail popup (API's own field order). */
  readonly productionStepKeys = PRODUCTION_STEP_RESULT_KEYS;

  /** Repair popup state — opened from a Failed Booking History row. */
  readonly repairOpen = signal(false);
  readonly repairLoading = signal(false);
  readonly repairError = signal<string | null>(null);
  readonly repairContext = signal<RepairContext | null>(null);
  readonly repairResult = signal<RepairHistoryResult | null>(null);
  readonly selectedRepairStation = signal<RepairStation | null>(null);

  /** Column order for the Repair popup's upper history table. */
  readonly repairHistoryKeys = REPAIR_HISTORY_KEYS;

  /** Repair stations for the plant in the URL (separate from KPI stations). */
  readonly repairStations = computed<RepairStation[]>(() =>
    repairStationsForPlant(this.plantContext.plant().id)
  );

  /**
   * Prefix filter for the Measurements table (MEASURE_NAME column).
   * Case-insensitive "starts with": 'i_sc' finds 'i_sch5V', 'u_c' finds
   * 'u_cbusH_0'. Trimmed; empty shows every row.
   */
  readonly measureFilter = signal('');

  /**
   * State filter for the Measurements table: 'both' shows every row, 'pass'
   * only MEASURE_FAIL_CODE 0, 'failed' only 1.
   */
  readonly stateFilter = signal<'both' | 'pass' | 'failed'>('both');
  readonly stationFilter = signal('');

  readonly activeFilters = computed(() => ({
    STATION_DESC: this.stationFilter() !== '',
    MEASURE_NAME: this.measureFilter().trim() !== '',
    MEASURE_FAIL_CODE: this.stateFilter() !== 'both'
  }));
  readonly hasMeasureFilters = computed(() => Object.values(this.activeFilters()).some(Boolean));

  clearMeasureFilters(): void {
    this.stationFilter.set('');
    this.measureFilter.set('');
    this.stateFilter.set('both');
  }

  readonly availableStations = computed<string[]>(() => {
    const rows = this.result()?.measureRows ?? [];
    const stationIndex = SERIAL_MEASURE_KEYS.indexOf('STATION_DESC');

    if (stationIndex < 0) {
      return [];
    }

    return [...new Set(
      rows
        .map((row) => (row[stationIndex] ?? '').trim())
        .filter((station) => station !== '')
    )].sort((a, b) => a.localeCompare(b));
  });

  /** <select> writes plain strings; normalise into the union above. */
  onStateFilterChange(value: string): void {
    this.stateFilter.set(value === 'pass' || value === 'failed' ? value : 'both');
  }

  /**
   * Result-table header display name: looked up in HEADER_LABELS, with the
   * raw API key name as the fallback. Shared by the Booking and Measurements
   * tables.
   */
  tableHeaderLabel(key: string): string {
    return HEADER_LABELS[key] ?? key;
  }

  /** Match all active station, name-prefix and state filters. */
  readonly filteredMeasureRows = computed<string[][]>(() => {
    const rows = this.result()?.measureRows ?? [];
    const needle = this.measureFilter().trim().toLowerCase();
    const state = this.stateFilter();
    const selectedStation = this.stationFilter();
    // Indices derived from the key list, not hard-coded: reordering the keys
    // must not silently make the filters compare the wrong columns.
    const nameIndex = SERIAL_MEASURE_KEYS.indexOf('MEASURE_NAME');
    const failIndex = SERIAL_MEASURE_KEYS.indexOf('MEASURE_FAIL_CODE');
    const stationIndex = SERIAL_MEASURE_KEYS.indexOf('STATION_DESC');

    return rows.filter((row) => {
      if (state !== 'both' && failIndex >= 0) {
        const code = (row[failIndex] ?? '').trim();
        if (state === 'pass' && code !== '0') {
          return false;
        }
        if (state === 'failed' && code !== '1') {
          return false;
        }
      }
      if (needle !== '' && nameIndex >= 0) {
        const measureName = (row[nameIndex] ?? '').toLowerCase();
        if (!measureName.startsWith(needle)) {
          return false;
        }
      }
      if (selectedStation !== '' && stationIndex >= 0) {
        const station = (row[stationIndex] ?? '').trim();

        if (station !== selectedStation) {
          return false;
        }
      }

      return true;
    });
  });

  /**
   * Booking rows rendered for display, with three columns reformatted:
   * BOOK_DATE comes back as an epoch-milliseconds timestamp ('1789954703418')
   * and is shown as a plain date 'YYYY-MM-DD'; PROCESS_LAYER is a bare number
   * ('2') and gets its API legend appended ('2 (position independent)').
   * BOOK_STATE becomes a state chip (see BOOK_STATE_LABELS).
   *
   * The API also requests HIDDEN STATION_NUMBER / WORKSTEP_DESC columns so the
   * Repair popup can call trGetSerialNumberHistoryData with the numeric station
   * behind the visible STATION_DESC label and filter to THIS work step only.
   * All indices are key-based, never hard-coded.
   */
  readonly bookingDisplayRows = computed<BookingRowView[]>(() => {
    const dateIdx = SERIAL_BOOKING_REQUEST_KEYS.indexOf('BOOK_DATE');
    const layerIdx = SERIAL_BOOKING_REQUEST_KEYS.indexOf('PROCESS_LAYER');
    const stateIdx = SERIAL_BOOKING_REQUEST_KEYS.indexOf('BOOK_STATE');
    const stationNumberIdx = SERIAL_BOOKING_REQUEST_KEYS.indexOf('STATION_NUMBER');
    const stationLabelIdx = SERIAL_BOOKING_REQUEST_KEYS.indexOf('STATION_DESC');
    const workstepNumberIdx = SERIAL_BOOKING_REQUEST_KEYS.indexOf('WORKSTEP_NUMBER');
    const workstepLabelIdx = SERIAL_BOOKING_REQUEST_KEYS.indexOf('WORKSTEP_DESC');

    return (this.result()?.bookingRows ?? []).map((row) => ({
      // Only DISPLAY keys become table cells; STATION_NUMBER / WORKSTEP_DESC stay hidden.
      cells: SERIAL_BOOKING_KEYS.map((key, col) =>
        this.formatBookingCell(key, row[col] ?? '')
      ),
      // Repair is only for a raw BOOK_STATE === 1 (Failed).
      repairAllowed: (row[stateIdx] ?? '').trim() === '1',
      stationNumber: (row[stationNumberIdx] ?? '').trim(),
      stationLabel: (row[stationLabelIdx] ?? '').trim(),
      workstepNumber: (row[workstepNumberIdx] ?? '').trim(),
      workstepLabel: (row[workstepLabelIdx] ?? '').trim()
    }));
  });

  private formatBookingCell(key: string, raw: string): StatusCell {
    if (key === 'BOOK_STATE') {
      return this.formatBookState(raw);
    }
    if (key === 'BOOK_DATE') {
      return { text: this.formatBookDate(raw), status: null };
    }
    if (key === 'PROCESS_LAYER') {
      return { text: this.formatProcessLayer(raw), status: null };
    }
    return { text: raw, status: null };
  }

  /**
   * '2' → '2 (position independent)'. The bare number is kept in front so the
   * raw API value stays auditable; the legend follows in parentheses. Values
   * outside the 0/1/2 legend (or empty) pass through unchanged.
   */
  private formatProcessLayer(raw: string): string {
    const trimmed = raw.trim();
    const label = PROCESS_LAYER_LABELS[trimmed];
    return label ?? raw;
  }

  /** BOOK_STATE number → state chip; anything outside 0–4 keeps the raw text. */
  private formatBookState(raw: string): StatusCell {
    const label = BOOK_STATE_LABELS[raw.trim()];
    return label ? { ...label } : { text: raw, status: null };
  }

  /**
   * BOOK_DATE → '2026-11-05' (operator's local date — the instant is absolute,
   * the calendar day it lands on is not). iTAC normally sends epoch
   * milliseconds; values below 1e12 are read as epoch SECONDS (legacy
   * payloads). ISO/date-time strings are reduced to their date part so a
   * server-side format change cannot put a time into a Date column.
   */
  private formatBookDate(raw: string): string {
    const trimmed = raw.trim();
    const isoDate = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s]|$)/);
    if (isoDate) {
      return isoDate[1];
    }
    if (!/^\d+$/.test(trimmed)) {
      return raw;
    }
    const num = Number(trimmed);
    const date = new Date(num >= 1e12 ? num : num * 1000);
    if (Number.isNaN(date.getTime())) {
      return raw;
    }
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }

  /**
   * Failure Data rows — ONE PER FAILURE NOTE, never aggregated: the same
   * workstep legitimately produces several notes with different
   * TEST_STEP_NAME, and telling those test steps apart is the point of the
   * table, so grouping them would hide the answer.
   *
   * Column indices come from SERIAL_SLIP_KEYS rather than fixed numbers (the
   * pattern every table on this page uses): reordering the key list must not
   * quietly feed INFO into Station. BOOK_DATE carries the same epoch
   * milliseconds as the other tables and is rendered 'YYYY-MM-DD'. Empty
   * cells become '—' so a blank COMP_NAME reads as "nothing recorded".
   */
  readonly failureSlipRows = computed<FailureSlipRow[]>(() => {
    const dateIdx = SERIAL_SLIP_KEYS.indexOf('BOOK_DATE');
    const seqIdx = SERIAL_SLIP_KEYS.indexOf('SEQUENCE_NUMBER');
    const stepIdx = SERIAL_SLIP_KEYS.indexOf('WORKSTEP_NUMBER');
    const stationIdx = SERIAL_SLIP_KEYS.indexOf('STATION_NUMBER');
    const compIdx = SERIAL_SLIP_KEYS.indexOf('COMP_NAME');
    const testIdx = SERIAL_SLIP_KEYS.indexOf('TEST_STEP_NAME');
    const infoIdx = SERIAL_SLIP_KEYS.indexOf('INFO');

    const cell = (row: string[], index: number): string =>
      index < 0 ? '' : (row[index] ?? '').trim();

    return (this.result()?.failureSlips ?? []).map((row) => {
      // Trim only the edges: INFO's internal newlines are what the popup
      // renders (white-space: pre-wrap), so they must survive.
      const info = infoIdx < 0 ? '' : (row[infoIdx] ?? '').trim();

      return {
        bookDate: this.dash(this.formatBookDate(cell(row, dateIdx))),
        sequence: this.dash(cell(row, seqIdx)),
        workstep: this.dash(cell(row, stepIdx)),
        station: this.dash(cell(row, stationIdx)),
        component: this.dash(cell(row, compIdx)),
        testStepName: this.dash(cell(row, testIdx)),
        info: this.dash(info)
      };
    });
  });

  /** Blank result-table cell → '—' ("nothing recorded" beats an empty gap). */
  private dash(value: string): string {
    return value.trim() === '' ? '—' : value;
  }

  /** Open the View note popup for one failure note. */
  openFailureNote(row: FailureSlipRow): void {
    this.activeSlip.set(row);
  }

  /** Close it — from the X, the Close button, the backdrop or Esc. */
  closeFailureNote(): void {
    this.activeSlip.set(null);
  }

  /** Column title for one next-step detail field. */
  productionStepHeaderLabel(key: ProductionStepKey): string {
    return PRODUCTION_STEP_HEADER_LABELS[key];
  }

  /** Display value for one detail cell: layer legend + '—' for empty cells. */
  productionStepCell(row: ProductionStepRow, key: ProductionStepKey): string {
    return this.dash(key === 'PROCESS_LAYER' ? this.formatProcessLayer(row[key]) : row[key]);
  }

  /** Open the cached next-step detail popup for one Panel Info row. */
  openPanelDetails(row: PanelRow): void {
    if (row.detail === null) {
      return;
    }
    this.activePanelRow.set(row);
  }

  /** Close the detail popup — X, Close button, backdrop or Esc. */
  closePanelDetails(): void {
    this.activePanelRow.set(null);
  }

  /** Column title for the Repair popup's upper history table. */
  repairHeaderLabel(key: string): string {
    return REPAIR_HISTORY_HEADER_LABELS[key] ?? key;
  }

  /** Display cell for one Repair history field (layer legend + dash for empty). */
  repairCell(row: RepairHistoryRow, key: string): string {
    const value =
      key === 'BOOK_REFERENCE'
        ? row.bookReference
        : key === 'PROCESS_LAYER'
          ? row.processLayer
          : key === 'SEQUENCE_NUMBER'
            ? row.sequence
            : key === 'STATION_DESC'
              ? row.station
              : row.workstep;
    return this.dash(key === 'PROCESS_LAYER' ? this.formatProcessLayer(value) : value);
  }

  /**
   * Open the Repair popup for one Failed booking row. The API call uses the
   * QUERIED serial number + this ROW's hidden numeric Station number. iTAC can
   * return the whole serial history, so the result is narrowed to THIS row's
   * station + work step before rendering.
   */
  async openRepair(row: BookingRowView): Promise<void> {
    const history = this.result();
    if (!history || !row.repairAllowed) {
      return;
    }

    this.repairOpen.set(true);
    this.repairLoading.set(true);
    this.repairError.set(null);
    this.repairResult.set(null);
    this.selectedRepairStation.set(null);
    const context: RepairContext = {
      serialNumber: history.serialNumber,
      stationNumber: row.stationNumber,
      stationLabel: row.stationLabel,
      workstepNumber: row.workstepNumber,
      workstepLabel: row.workstepLabel
    };
    this.repairContext.set(context);

    if (row.stationNumber === '') {
      this.repairError.set('This booking row has no numeric station number.');
      this.repairLoading.set(false);
      return;
    }

    try {
      const target = this.plantContext.resolution();
      const result = await this.itac.getRepairHistory(context.stationNumber, context.serialNumber);
      if (this.repairContext() !== context) return;
      // iTAC often ignores stationNumber and returns the whole serial history.
      // Keep only the FAILED booking that belongs to the clicked Work step +
      // Station: BOOK_STATE 1 is Pass's opposite and the only repairable state.
      const matchingRows = result.rows.filter((historyRow) => {
        const stationMatch =
          historyRow.stationNumber !== ''
            ? historyRow.stationNumber === row.stationNumber
            : historyRow.station === row.stationLabel;
        const workstepMatch =
          historyRow.workstepNumber !== ''
            ? historyRow.workstepNumber === row.workstepNumber
            : historyRow.workstep === row.workstepLabel;
        const failedMatch = historyRow.bookState === '1';
        return stationMatch && workstepMatch && failedMatch;
      });
      this.repairResult.set({ ...result, rows: matchingRows });
      if (result.returnValue !== 0) {
        const text = await this.errors.getErrorText(result.returnValue, target);
        if (this.repairContext() !== context) return;
        this.repairError.set(`iTAC returned ${result.returnValue}: ${text}`);
      }
    } catch (err) {
      if (this.repairContext() !== context) return;
      const message = err instanceof Error ? err.message : String(err);
      this.repairError.set(message);
      this.toast.error('Repair history failed', message);
    } finally {
      if (this.repairContext() === context) this.repairLoading.set(false);
    }
  }

  /** Close the Repair popup — X, backdrop or Esc. */
  closeRepair(): void {
    this.repairOpen.set(false);
    this.repairContext.set(null);
    this.repairLoading.set(false);
  }

  /** Local selection only — no booking API is wired yet. */
  selectRepairStation(station: RepairStation): void {
    this.selectedRepairStation.set(station);
  }

  /** Single Esc handler shared by all popups on this page. */
  closePopups(): void {
    this.closeFailureNote();
    this.closePanelDetails();
    this.closeRepair();
  }

  /**
   * filteredMeasureRows rendered for display: the MEASURE_FAIL_CODE column
   * becomes a state chip — green dot + "Pass" for 0, red dot + "Failed" for 1
   * (the API spec's two states); anything else keeps the raw value. The
   * column index is derived from the key list, not hard-coded.
   */
  readonly measureDisplayRows = computed<StatusCell[][]>(() => {
    const failIdx = SERIAL_MEASURE_KEYS.indexOf('MEASURE_FAIL_CODE');
    return this.filteredMeasureRows().map((row) =>
      row.map((cell, col): StatusCell => {
        if (col !== failIdx) {
          return { text: cell, status: null };
        }
        const code = cell.trim();
        if (code === '0') {
          return { text: 'Pass', status: 'pass' };
        }
        if (code === '1') {
          return { text: 'Failed', status: 'fail' };
        }
        return { text: cell, status: null };
      })
    );
  });

  /**
   * Plant context line under the page title ('Sofia 0530'), so the operator
   * always knows WHICH plant's serial history a scan will query. Silenced for
   * an unknown plant code: the banner below names the problem, and a
   * "Jinan 0480" subtitle under it would contradict the URL.
   */
  readonly subtitle = computed<string>(() =>
    this.plantContext.unknownPlant() ? '' : this.plantContext.displayName()
  );

  /**
   * Unknown plant code in the URL: searching now would silently fall back to
   * the DEFAULT plant's iTAC — one site's history shown under another site's
   * URL. Same wording as the KPI dashboard's banner so the pages read alike.
   */
  readonly blockedReason = computed<string | null>(() => {
    if (!this.plantContext.unknownPlant()) {
      return null;
    }
    const raw = this.plantContext.resolution().raw;
    return `Plant "${raw}" is not configured. Add it to plant.config.ts, or check the URL your integration tool generates.`;
  });

  async search(): Promise<void> {
    if (this.blockedReason() !== null) {
      return;
    }

    const serialNumber = this.serialNumber().trim();
    if (!serialNumber) {
      this.error.set('Please enter a Product Key / Serial Number.');
      return;
    }

    // The result is cleared during loading, so compare against the last submission.
    if (serialNumber !== this.lastSubmittedSerial) {
      this.clearMeasureFilters();
      this.lastSubmittedSerial = serialNumber;
    }

    // Only the latest submitted scan may update the history, even for A → B → A.
    const requestId = ++this.historyRequestId;
    // Keep the serial on the URL (replaceUrl — no extra history entries), so
    // refresh / browser-back land on this serial's page instead of an empty
    // form.
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: this.queryParamsFor(serialNumber),
      replaceUrl: true
    });

    this.loading.set(true);
    this.error.set(null);
    this.result.set(null);
    // A popup left open from the previous serial would outlive its own data.
    this.activeSlip.set(null);
    this.activePanelRow.set(null);
    this.closeRepair();

    try {
      const target = this.plantContext.resolution();
      const result = await this.itac.getSerialHistory(serialNumber);
      if (requestId !== this.historyRequestId || this.destroyRef.destroyed) return;
      if (result.returnValue !== 0) {
        const text = await this.errors.getErrorText(result.returnValue, target);
        throw new Error(`iTAC returned ${result.returnValue}: ${text}`);
      }
      this.result.set({ ...result, serialNumber });
      this.toast.success('Serial number loaded', serialNumber);
    } catch (err) {
      if (requestId !== this.historyRequestId || this.destroyRef.destroyed) return;
      const message = err instanceof Error ? err.message : String(err);
      this.error.set(message);
      this.toast.error('Serial number query failed', message);
    } finally {
      if (requestId === this.historyRequestId && !this.destroyRef.destroyed) this.loading.set(false);
    }
  }

  /**
   * Arriving from the OTHER page (or a refreshed / shared URL) already carries
   * ?serial= — pre-fill the input and run THIS page's query right away, so one
   * button click on the other page lands on a page that starts loading
   * immediately. Landing without ?serial= (rail link) keeps the old behaviour:
   * type, then click the button.
   */
  ngOnInit(): void {
    const serial = (this.route.snapshot.queryParamMap.get('serial') ?? '').trim();
    if (!serial) {
      return;
    }
    this.serialNumber.set(serial);
    this.onScanEnter();
  }

  onScanEnter(): void {
    if (this.isPanelPage) {
      if (!this.panelLoading()) void this.panelInfo();
      return;
    }
    void this.search();
  }

  /**
   * Execute button. On the Execute page it queries in place (always fresh, as
   * before); on the Panel Info page it JUMPS to the Execute page — the new
   * instance auto-queries from ?serial= (ngOnInit).
   */
  onExecute(): void {
    if (!this.isPanelPage) {
      this.search();
      return;
    }
    if (this.blockedReason() !== null) {
      return;
    }
    const serialNumber = this.serialNumber().trim();
    if (!serialNumber) {
      this.error.set('Please enter a Product Key / Serial Number.');
      return;
    }
    this.router.navigate(['/serial'], { queryParams: this.queryParamsFor(serialNumber) });
  }

  /**
   * Panel Info button. On the Panel Info page it re-queries in place (always
   * fresh); on the Execute page it JUMPS to the Panel Info page — its OWN
   * page, never appended under the Execute tables.
   */
  onPanelInfo(): void {
    if (this.isPanelPage) {
      this.panelInfo();
      return;
    }
    if (this.blockedReason() !== null) {
      return;
    }
    const serialNumber = this.serialNumber().trim();
    if (!serialNumber) {
      this.panelError.set('Please enter a Product Key / Serial Number.');
      return;
    }
    this.router.navigate(['/serial/panel'], { queryParams: this.queryParamsFor(serialNumber) });
  }

  /**
   * Full query-param set for a serial on either page: the plant (address bar
   * first — same rule as the shell's rail links, see AppComponent) plus the
   * serial being looked at. Used both for the cross-page jumps and for the
   * in-place ?serial= sync in search()/panelInfo().
   */
  private queryParamsFor(serialNumber: string): Record<string, string> {
    const plantFromUrl = new URLSearchParams(window.location.search).get('plant');
    return { plant: plantFromUrl ?? this.plantContext.plant().id, serial: serialNumber };
  }

  /**
   * Panel Info (plan C): resolve the panel members, fetch each sub-PCB's
   * route history CONCURRENTLY, and render one aggregated row per PCB —
   * "which PCB failed" answerable at a glance instead of scanning every
   * serial by hand.
   */
  async panelInfo(): Promise<void> {
    if (this.blockedReason() !== null) {
      return;
    }

    const serialNumber = this.serialNumber().trim();
    if (!serialNumber) {
      this.panelError.set('Please enter a Product Key / Serial Number.');
      return;
    }

    // Same ?serial= sync as search() — see there.
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: this.queryParamsFor(serialNumber),
      replaceUrl: true
    });

    this.panelLoading.set(true);
    this.panelError.set(null);
    this.panelResult.set(null);
    this.activePanelRow.set(null);
    this.closeRepair();

    try {
      const target = this.plantContext.resolution();
      const members = await this.itac.getPanelMembers(serialNumber);
      // Non-empty array wins over the error code: querying a MEMBER serial
      // answers -203 yet returns the full panel (confirmed on the live API).
      if (members.members.length === 0) {
        const text = members.returnValue !== 0
          ? await this.errors.getErrorText(members.returnValue, target)
          : 'no serial numbers returned';
        throw new Error(`iTAC returned ${members.returnValue}: ${text}`);
      }

      // One history call per PCB, all at once. A single PCB's failure becomes
      // an error ROW, never a rejected Promise that kills the whole table.
      const perPcb = await Promise.all(
        members.members.map(async (member) => {
          try {
            return { member, history: await this.itac.getPanelPcbHistory(member.serialNumber, target) };
          } catch (err) {
            return { member, history: null, error: err instanceof Error ? err.message : String(err) };
          }
        })
      );

      const ordered = [...perPcb].sort((a, b) => a.member.serialNumberPos - b.member.serialNumberPos);
      const baseRows = ordered.map((entry) => this.buildPanelRow(entry));
      // The Workstep Description column AND the click-to-open detail popup
      // share ONE next-step call per PCB: request all 10 fields once, cache
      // the full rows on the PanelRow, and derive the table cell from
      // WORKSTEP_DESC. This avoids a second round-trip per clicked serial.
      // A failed/empty lookup degrades to '—' in that ONE cell and keeps its
      // error inside the popup — it never fails the whole table.
      const rows = await Promise.all(
        baseRows.map(async (row): Promise<PanelRow> => {
          if (row.error !== null || row.station === '—' || row.station.trim() === '') {
            return { ...row, detail: null };
          }
          try {
            const next = await this.itac.getNextProductionStep(row.station, row.serialNumber, target);
            return {
              ...row,
              workstep: next.workstepDesc !== '' ? next.workstepDesc : '—',
              detail: {
                returnValue: next.returnValue,
                rows: next.rows,
                error: next.returnValue < 0 ? `iTAC returned ${next.returnValue}` : null
              }
            };
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return {
              ...row,
              workstep: '—',
              detail: { returnValue: -1, rows: [], error: message }
            };
          }
        })
      );
      const firstOk = ordered.find((entry) => entry.history !== null)?.history;
      // Position 1 IS the panel reference (= the first PCB's serial).
      const panelRef = members.members.find((m) => m.serialNumberPos === 1)?.serialNumber ?? serialNumber;

      this.panelResult.set({
        panelRef,
        serialNumber,
        partNumber: firstOk?.partNumber ?? '',
        partDesc: firstOk?.partDesc ?? '',
        workOrderNumber: firstOk?.workOrderNumber ?? '',
        quantity: firstOk?.quantity ?? '',
        rows
      });
      this.toast.success('Panel loaded', `${rows.length} PCBs`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.panelError.set(message);
      this.toast.error('Panel query failed', message);
    } finally {
      this.panelLoading.set(false);
    }
  }

  /**
   * Plan C aggregation — ONE row per PCB, with fail-overturn baked in:
   *  - a workstep's verdict is its LAST booking ("last-wins"), and only a
   *    re-run of the SAME workstep on the SAME process layer may overturn an
   *    earlier fail (same-workstep + same-layer double check). A soldering
   *    side pass never clears a component side fail — the "second run"
   *    through the same line is evidence, not an overturn;
   *  - any workstep whose VERDICT is non-pass (fail/scrap/in-process/invalid)
   *    makes that step the PCB's state, pointing at WHERE it went wrong —
   *    the earliest such step along the route wins;
   *  - all verdicts pass (overturned steps included) show the LAST booking
   *    with a Pass chip — no "was reworked" marker;
   *  - several still-failed steps: the earliest is shown and the chip carries
   *    a ×N marker counting the final failed steps (overturned ones don't
   *    count: "Failed ×3" = earliest of 3 steps still failing).
   */
  private buildPanelRow(
    entry: { member: PanelMember; history: PanelPcbHistoryResult | null; error?: string }
  ): PanelRow {
    const { member, history } = entry;

    if (entry.error !== undefined || history === null) {
      return {
        serialNumber: member.serialNumber,
        serialNumberPos: member.serialNumberPos,
        state: { text: 'Error', status: null },
        layer: '—',
        station: '—',
        workstep: entry.error ?? 'No data returned',
        error: entry.error ?? 'No data returned',
        detail: null
      };
    }

    const stateIdx = PANEL_HISTORY_KEYS.indexOf('BOOK_STATE');
    const layerIdx = PANEL_HISTORY_KEYS.indexOf('PROCESS_LAYER');
    const stationIdx = PANEL_HISTORY_KEYS.indexOf('STATION_NUMBER');
    const stepIdx = PANEL_HISTORY_KEYS.indexOf('WORKSTEP_DESC');

    const rows = history.bookingRows;
    if (rows.length === 0) {
      return {
        serialNumber: member.serialNumber,
        serialNumberPos: member.serialNumberPos,
        state: { text: '—', status: null },
        layer: '—',
        station: '—',
        workstep: 'No booking rows',
        error: null,
        detail: null
      };
    }

    // Fail-overturn — the "double check": a fail is cleared only by a later
    // pass of the SAME workstep on the SAME process layer. A soldering-side
    // pass never clears a component-side fail (a second run through the line
    // is evidence, not an overturn). One bucket per (WORKSTEP_DESC,
    // PROCESS_LAYER); the bucket's LAST booking is that workstep's verdict.
    // Map keeps first-seen order, so buckets follow the route.
    const verdictByKey = new Map<string, string[]>();
    for (const row of rows) {
      // JSON key = whitespace-proof and collision-free (descriptions contain
      // spaces; 'SPI 1' + '0' must not collide with 'SPI' + '1 0').
      const key = JSON.stringify([(row[stepIdx] ?? '').trim(), (row[layerIdx] ?? '').trim()]);
      verdictByKey.set(key, row); // overwrite = later booking wins
    }
    const verdictRows = [...verdictByKey.values()];
    const nonPass = verdictRows.filter((row) => (row[stateIdx] ?? '').trim() !== '0');
    const failed = verdictRows.filter((row) => ['1', '2'].includes((row[stateIdx] ?? '').trim()));
    const picked = nonPass[0] ?? rows[rows.length - 1];
    const state = this.formatBookState(picked[stateIdx] ?? '');
    // Several worksteps still failing after overturns: show the earliest and
    // mark how many more are hiding behind it ("Failed ×3" = earliest of 3
    // still-failing worksteps; overturned ones don't count).
    if (failed.length > 1 && (state.status === 'fail' || state.status === 'scrap')) {
      state.text = `${state.text} ×${failed.length}`;
    }

    return {
      serialNumber: member.serialNumber,
      serialNumberPos: member.serialNumberPos,
      state,
      layer: this.formatProcessLayer(picked[layerIdx] ?? ''),
      station: picked[stationIdx] ?? '',
      // Provisional — panelInfo() overwrites this with the NEXT production
      // step (trGetNextProductionStep); only error/no-booking rows keep the
      // text written here.
      workstep: picked[stepIdx] ?? '',
      error: null,
      detail: null
    };
  }
}
