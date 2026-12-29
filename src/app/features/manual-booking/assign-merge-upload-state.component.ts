import { ItacErrorService } from '../../core/services/itac-error.service';
import { Component, computed, inject, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BookingApiService } from '../../core/services/booking-api.service';
import { ToastService } from '../../core/ui/toast.service';
import type { AssignMergeUploadParams, MergeSerialData } from '../../core/models/itac.models';

interface Choice {
  /** Operator-facing text only — digits stay internal in `value`. */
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

interface MergeRequestPreview {
  stationNumber: string;
  processLayer: number;
  processLayerLabel: string;
  serialNumberRef: string;
  /** Fixed at -1. */
  serialNumberRefPos: number;
  serialNumberArray: MergeSerialData[];
  serialNumberSlave: string;
  /** Operator-selected panel mode + label for the confirmation dialog. */
  multiplePanel: number;
  multiplePanelLabel: string;
  /** Fixed defaults. */
  doUploadState: number;
  serialNumberState: number;
}

interface MergeOutcome {
  returnValue: number;
  text: string;
  /** Exact operator-visible payload, including fixed defaults, for auditing. */
  request: MergeRequestPreview;
}

function emptyRow(position: number): MergeSerialData {
  return { serialNumber: '', serialNumberPos: position, serialNumberOld: null };
}

/**
 * trAssignSerialNumberMergeAndUploadState — TEST iTAC only.
 *
 * Unlike trUploadState this action takes a dynamic serialNumberArray, so the
 * page edits that array as rows and replaces the signal array on every change
 * (never mutating a row in place — computed previews must react).
 */
@Component({
  selector: 'app-assign-merge-upload-state',
  standalone: true,
  imports: [FormsModule, JsonPipe],
  templateUrl: './assign-merge-upload-state.component.html',
  styleUrl: './assign-merge-upload-state.component.scss'
})
export class AssignMergeUploadStateComponent {
  private readonly errors = inject(ItacErrorService);
  private readonly itac = inject(BookingApiService);
  private readonly toast = inject(ToastService);

  readonly processLayers = PROCESS_LAYERS;
  readonly panelModes = PANEL_MODES;

  readonly stationNumber = signal('');
  readonly serialNumberRef = signal('');
  readonly serialNumberSlave = signal('');
  readonly processLayer = signal<number | null>(null);
  readonly multiplePanel = signal<number | null>(null);
  readonly serialRows = signal<MergeSerialData[]>([emptyRow(1)]);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly confirmOpen = signal(false);
  readonly results = signal<MergeOutcome[]>([]);

  /** Trimmed/normalised rows used by both validation and the API payload. */
  readonly normalizedRows = computed<MergeSerialData[]>(() =>
    this.serialRows().map((row) => ({
      serialNumber: row.serialNumber.trim(),
      serialNumberPos: Number(row.serialNumberPos),
      serialNumberOld:
        row.serialNumberOld === null || row.serialNumberOld.trim() === ''
          ? null
          : row.serialNumberOld.trim()
    }))
  );

  readonly canSubmit = computed(
    () =>
      !this.loading() &&
      this.stationNumber().trim() !== '' &&
      this.serialNumberRef().trim() !== '' &&
      this.serialNumberSlave().trim() !== '' &&
      this.processLayer() !== null &&
      this.multiplePanel() !== null &&
      this.normalizedRows().length > 0 &&
      this.normalizedRows().every(
        (row) => row.serialNumber !== '' && Number.isInteger(row.serialNumberPos) && row.serialNumberPos > 0
      )
  );

  readonly processLayerLabel = computed(() => this.labelFor(PROCESS_LAYERS, this.processLayer()));
  readonly multiplePanelLabel = computed(() => this.labelFor(PANEL_MODES, this.multiplePanel()));

  readonly payloadPreview = computed<MergeRequestPreview>(() => ({
    stationNumber: this.stationNumber().trim(),
    processLayer: this.processLayer() ?? 0,
    processLayerLabel: this.processLayerLabel(),
    serialNumberRef: this.serialNumberRef().trim(),
    serialNumberRefPos: -1,
    serialNumberArray: this.normalizedRows(),
    serialNumberSlave: this.serialNumberSlave().trim(),
    multiplePanel: this.multiplePanel() ?? 0,
    multiplePanelLabel: this.multiplePanelLabel(),
    doUploadState: 0,
    serialNumberState: 0
  }));

  labelFor(choices: Choice[], value: number | null): string {
    if (value === null) {
      return '—';
    }
    return choices.find((choice) => choice.value === value)?.label ?? String(value);
  }

  addRow(): void {
    const nextPosition =
      Math.max(0, ...this.serialRows().map((row) => Number(row.serialNumberPos) || 0)) + 1;
    this.serialRows.update((rows) => [...rows, emptyRow(nextPosition)]);
  }

  removeRow(index: number): void {
    if (this.serialRows().length <= 1) {
      return;
    }
    this.serialRows.update((rows) => rows.filter((_, i) => i !== index));
  }

  updateText(index: number, field: 'serialNumber' | 'serialNumberOld', value: string): void {
    this.serialRows.update((rows) =>
      rows.map((row, i) =>
        i !== index
          ? row
          : {
              ...row,
              [field]: field === 'serialNumberOld' && value.trim() === '' ? null : value
            }
      )
    );
  }

  updatePosition(index: number, value: string | number | null): void {
    const parsed = Number(value);
    this.serialRows.update((rows) =>
      rows.map((row, i) =>
        i === index ? { ...row, serialNumberPos: Number.isFinite(parsed) ? parsed : 0 } : row
      )
    );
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

    const preview = this.payloadPreview();
    const params: AssignMergeUploadParams = {
      stationNumber: preview.stationNumber,
      processLayer: preview.processLayer,
      serialNumberRef: preview.serialNumberRef,
      serialNumberArray: preview.serialNumberArray,
      serialNumberSlave: preview.serialNumberSlave,
      multiplePanel: preview.multiplePanel
    };

    try {
      const result = await this.itac.assignSerialNumberMergeAndUploadState(params);
      const text =
        result.returnValue === 0 ? 'Success' : await this.errors.getErrorTextTest(result.returnValue);

      this.results.set([{ returnValue: result.returnValue, text, request: preview }]);

      if (result.returnValue === 0) {
        this.toast.success('Merge request complete', `return_value ${result.returnValue}`);
      } else {
        this.toast.warning('Merge request returned a code', `return_value ${result.returnValue}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.error.set(message);
      this.results.set([{ returnValue: -1, text: message, request: preview }]);
      this.toast.error('Merge request failed', message);
    } finally {
      this.loading.set(false);
    }
  }
}
