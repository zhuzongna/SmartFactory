import { ItacErrorService } from '../../core/services/itac-error.service';
import { Component, computed, inject, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BookingApiService } from '../../core/services/booking-api.service';
import { ToastService } from '../../core/ui/toast.service';
import type { UploadStateParams } from '../../core/models/itac.models';

interface Choice {
  /** Operator-facing text only — no numeric prefix; digits stay internal. */
  label: string;
  value: number;
}

const PROCESS_LAYERS: Choice[] = [
  { label: 'Component side', value: 0 },
  { label: 'Soldering side', value: 1 },
  { label: 'Position independent', value: 2 }
];

const STATES: Choice[] = [
  { label: 'Pass', value: 0 },
  { label: 'Fail', value: 1 },
  { label: 'Scrap', value: 2 }
];

const PANEL_MODES: Choice[] = [
  { label: 'Single panel', value: 0 },
  { label: 'Multiple panel', value: 1 }
];

interface UploadOutcome {
  serial: string;
  returnValue: number;
  text: string;
  resultValues: string[];
  /** Exact payload sent — kept so a disputed write can be audited. */
  request: UploadStateParams;
}

/**
 * trUploadState — WRITES serial state on the TEST iTAC. All choices default to
 * unselected so nothing is sent by accident; a confirmation dialog shows the
 * exact numbers before the write happens.
 */
@Component({
  selector: 'app-upload-state',
  standalone: true,
  imports: [FormsModule, JsonPipe],
  templateUrl: './upload-state.component.html',
  styleUrl: './upload-state.component.scss'
})
export class UploadStateComponent {
  private readonly errors = inject(ItacErrorService);
  private readonly itac = inject(BookingApiService);
  private readonly toast = inject(ToastService);

  readonly processLayers = PROCESS_LAYERS;
  readonly states = STATES;
  readonly panelModes = PANEL_MODES;

  readonly stationNumber = signal('');
  readonly serialsInput = signal('');
  readonly processLayer = signal<number | null>(null);
  readonly serialNumberState = signal<number | null>(null);
  readonly duplicateSerialNumber = signal<number | null>(null);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly results = signal<UploadOutcome[]>([]);
  readonly confirmOpen = signal(false);

  /** One serial per line — supports a pasted batch with no extra logic. */
  readonly serials = computed<string[]>(() =>
    this.serialsInput()
      .split(/[\r\n]+/)
      .map((line) => line.trim())
      .filter((line) => line !== '')
  );

  readonly canSubmit = computed(
    () =>
      !this.loading() &&
      this.stationNumber().trim() !== '' &&
      this.processLayer() !== null &&
      this.serialNumberState() !== null &&
      this.duplicateSerialNumber() !== null &&
      this.serials().length > 0
  );

  readonly payloadPreview = computed(() => ({
    stationNumber: this.stationNumber().trim(),
    processLayer: this.processLayer(),
    processLayerLabel: this.labelFor(PROCESS_LAYERS, this.processLayer()),
    serialNumberState: this.serialNumberState(),
    serialNumberStateLabel: this.labelFor(STATES, this.serialNumberState()),
    duplicateSerialNumber: this.duplicateSerialNumber(),
    duplicateSerialNumberLabel: this.labelFor(PANEL_MODES, this.duplicateSerialNumber()),
    serialNumbers: this.serials()
  }));

  readonly serialListText = computed(() => this.serials().join('\n'));

  labelFor(choices: Choice[], value: number | null): string {
    if (value === null) {
      return '—';
    }
    return choices.find((choice) => choice.value === value)?.label ?? String(value);
  }

  openConfirm(): void {
    if (!this.canSubmit()) {
      return;
    }
    this.error.set(null);
    this.confirmOpen.set(true);
  }

  closeConfirm(): void {
    this.confirmOpen.set(false);
  }

  async execute(): Promise<void> {
    if (!this.canSubmit()) {
      return;
    }
    this.closeConfirm();
    this.loading.set(true);
    this.error.set(null);
    this.results.set([]);

    const base: UploadStateParams = {
      stationNumber: this.stationNumber().trim(),
      processLayer: this.processLayer()!,
      serialNumberRef: '',
      serialNumberState: this.serialNumberState()!,
      duplicateSerialNumber: this.duplicateSerialNumber()!
    };

    const collected: UploadOutcome[] = [];
    for (const serial of this.serials()) {
      const request: UploadStateParams = { ...base, serialNumberRef: serial };
      try {
        const result = await this.itac.uploadState(request);
        const text =
          result.returnValue === 0
            ? 'Success'
            : await this.errors.getErrorTextTest(result.returnValue);
        collected.push({
          serial,
          returnValue: result.returnValue,
          text,
          resultValues: result.serialNumberResultValues,
          request
        });
      } catch (err) {
        collected.push({
          serial,
          returnValue: -1,
          text: err instanceof Error ? err.message : String(err),
          resultValues: [],
          request
        });
      }
      this.results.set([...collected]);
    }

    this.loading.set(false);
    const failed = collected.filter((outcome) => outcome.returnValue !== 0).length;
    if (failed === 0) {
      this.toast.success('Manual booking complete', `${collected.length} serial(s) uploaded`);
    } else {
      this.toast.warning('Manual booking finished with errors', `${failed} of ${collected.length} failed`);
    }
  }
}
