import { ItacErrorService } from '../../core/services/itac-error.service';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BookingApiService } from '../../core/services/booking-api.service';
import { ToastService } from '../../core/ui/toast.service';
import type { CheckStateParams, SerialStateRow } from '../../core/models/itac.models';

interface Choice {
  label: string;
  value: number;
}

const PROCESS_LAYERS: Choice[] = [
  { label: 'Component side', value: 0 },
  { label: 'Soldering side', value: 1 },
  { label: 'Position independent', value: 2 }
];

const PANEL_MODES: Choice[] = [
  { label: 'Single panel', value: 0 },
  { label: 'Multiple panel', value: 1 }
];

/**
 * SERIAL_NUMBER_STATE legend supplied by the iTAC data dictionary:
 *  -1 = no state booking present, 0 = pass, 1 = fail, 2 = scrap.
 * This is a DIFFERENT enum from BOOK_STATE (0-4), so it has its own map.
 * Unknown codes are shown verbatim so nothing is silently hidden.
 */
const SERIAL_NUMBER_STATE_LABELS: Record<number, string> = {
  [-1]: 'No state booking present',
  0: 'Pass',
  1: 'Fail',
  2: 'Scrap'
};

/**
 * trCheckSerialNumberState — READ/CHECK on the TEST iTAC (no state is written).
 * Takes ONE serial; with Multiple panel the API resolves the whole panel.
 */
@Component({
  selector: 'app-check-state',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './check-state.component.html',
  styleUrl: './check-state.component.scss'
})
export class CheckStateComponent {
  private readonly errors = inject(ItacErrorService);
  private readonly itac = inject(BookingApiService);
  private readonly toast = inject(ToastService);

  readonly processLayers = PROCESS_LAYERS;
  readonly panelModes = PANEL_MODES;

  readonly stationNumber = signal('');
  readonly serialNumber = signal('');
  readonly processLayer = signal<number | null>(null);
  readonly checkMultiBoard = signal<number | null>(null);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly returnValue = signal<number | null>(null);
  readonly rows = signal<SerialStateRow[]>([]);

  readonly canSubmit = computed(
    () =>
      !this.loading() &&
      this.stationNumber().trim() !== '' &&
      this.serialNumber().trim() !== '' &&
      this.processLayer() !== null &&
      this.checkMultiBoard() !== null
  );

  /** Display label for a SERIAL_NUMBER_STATE; unknown codes fall back to the raw value. */
  stateLabel(state: number): string {
    return SERIAL_NUMBER_STATE_LABELS[state] ?? String(state);
  }

  async execute(): Promise<void> {
    if (!this.canSubmit()) {
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.rows.set([]);
    this.returnValue.set(null);

    const params: CheckStateParams = {
      stationNumber: this.stationNumber().trim(),
      processLayer: this.processLayer()!,
      checkMultiBoard: this.checkMultiBoard()!,
      serialNumber: this.serialNumber().trim()
    };

    try {
      const result = await this.itac.checkSerialNumberState(params);
      this.returnValue.set(result.returnValue);
      this.rows.set(result.rows);
      // return_value=5 ("not all records processed") is a warning, not a
      // failure — only negative values are errors.
      if (result.returnValue < 0) {
        this.error.set(await this.errors.getErrorTextTest(result.returnValue));
        this.toast.error('Check failed', `return_value ${result.returnValue}`);
      } else if (result.returnValue === 5) {
        this.toast.warning('Check completed with warnings', `${result.rows.length} record(s) returned`);
      } else {
        this.toast.success('Check complete', `${result.rows.length} record(s) returned`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.error.set(message);
      this.toast.error('Check failed', message);
    } finally {
      this.loading.set(false);
    }
  }
}
