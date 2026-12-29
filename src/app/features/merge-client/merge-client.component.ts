import { BomApiService } from '../../core/services/bom-api.service';
import {
  AfterViewInit,
  Component,
  ElementRef,
  QueryList,
  ViewChild,
  ViewChildren,
  computed,
  inject,
  signal
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MergeWorkflowService } from '../../core/services/merge-workflow.service';
import type { MergeRunResult } from '../../core/models/itac.models';

/**
 * Merge Client — the MPA "merge half-finished PCBs into a master product
 * label" flow, on the TEST iTAC only (/mes-test → scnt2838:9090).
 *
 * Scanning the WORK ORDER triggers a BOM lookup (mdataGetBomData); each BOM
 * PART_NUMBER is checked on the TEST iTAC with mdataGetPartData, and the
 * number of in-house parts (ATTRIBUTE_1 = 1) decides how many Scan PCB fields
 * appear. The operator scans one serial per field; Enter advances to the next
 * field and fires Execute on the last one.
 */
@Component({
  selector: 'app-merge-client',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './merge-client.component.html',
  styleUrl: './merge-client.component.scss'
})
export class MergeClientComponent implements AfterViewInit {
  private readonly bom = inject(BomApiService);
  private readonly itac = inject(MergeWorkflowService);

  @ViewChild('workOrderInput') private workOrderInput?: ElementRef<HTMLInputElement>;
  @ViewChild('productLabelInput') private productLabelInput?: ElementRef<HTMLInputElement>;
  @ViewChildren('pcbInput') private pcbInputs?: QueryList<ElementRef<HTMLInputElement>>;

  private readonly orderInput = signal('');
  readonly workOrder = this.orderInput.asReadonly();
  readonly productLabel = signal('');

  /** One entry per in-house PCB found in the BOM; empty until the WO is scanned. */
  readonly pcbSerials = signal<string[]>([]);

  /** BOM/material lookup state, separate from the merge Execute state. */
  readonly resolving = signal(false);
  readonly resolveError = signal<string | null>(null);
  private readonly resolvedBom = signal<{ workOrder: string; pcbCount: number } | null>(null);
  private lookupId = 0;

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<MergeRunResult | null>(null);

  /** Every mandatory field must be filled: WO, product label, and all PCBs. */
  readonly canExecute = computed(() => {
    const bom = this.resolvedBom();
    const serials = this.pcbSerials();
    return (
      !this.loading() &&
      !this.resolving() &&
      bom !== null &&
      bom.workOrder === this.workOrder().trim() &&
      this.productLabel().trim() !== '' &&
      bom.pcbCount > 0 &&
      serials.length === bom.pcbCount &&
      serials.every((serial) => serial.trim() !== '')
    );
  });

  ngAfterViewInit(): void {
    // The operator scans immediately on page load — put the cursor in the
    // first field so the very first beep is not lost.
    this.workOrderInput?.nativeElement.focus();
  }

  onWorkOrderChange(value: string): void {
    if (this.loading()) return;
    const changed = value.trim() !== this.workOrder().trim();
    this.orderInput.set(value);
    if (!changed) return;

    this.lookupId++;
    this.resolving.set(false);
    this.clearBom();
  }

  private clearBom(): void {
    this.resolvedBom.set(null);
    this.productLabel.set('');
    this.pcbSerials.set([]);
    this.resolveError.set(null);
    this.error.set(null);
    this.result.set(null);
  }

  /** Work order scan: resolve the PCB field count, then jump to product label. */
  async onWorkOrderEnter(event: Event, next: HTMLInputElement): Promise<void> {
    event.preventDefault();
    if (this.loading() || this.resolving()) return;
    if (this.workOrder().trim() === '') {
      this.workOrderInput?.nativeElement.focus();
      return;
    }
    const lookupId = ++this.lookupId;
    await this.resolvePcbs(lookupId);
    if (lookupId === this.lookupId && this.resolvedBom()) {
      next.focus();
      next.select();
    }
  }

  /**
   * Look up how many Scan PCB fields this work order needs:
   *   mdataGetBomData → distinct PART_NUMBER[] → mdataGetPartData ATTRIBUTE_1.
   * Resets any previous PCB values/results so a new WO starts clean.
   */
  private async resolvePcbs(lookupId: number): Promise<void> {
    const workOrder = this.workOrder().trim();
    this.clearBom();
    this.resolving.set(true);

    try {
      const partNumbers = await this.bom.getBomPartNumbers(workOrder);
      if (lookupId !== this.lookupId) return;
      if (partNumbers.length === 0) {
        throw new Error('The work order BOM returned no part numbers.');
      }

      const inHouseParts = await this.bom.getInHousePartNumbers(partNumbers);
      if (lookupId !== this.lookupId) return;
      // A work order with zero in-house parts cannot be merged — surface it.
      if (inHouseParts.length === 0) {
        this.resolveError.set('No in-house PCB found in this work order BOM.');
        return;
      }
      this.pcbSerials.set(new Array<string>(inHouseParts.length).fill(''));
      this.resolvedBom.set({ workOrder, pcbCount: inHouseParts.length });
    } catch (err) {
      if (lookupId !== this.lookupId) return;
      this.resolveError.set(err instanceof Error ? err.message : String(err));
    } finally {
      if (lookupId === this.lookupId) this.resolving.set(false);
    }
  }

  /**
   * Enter in a scan field advances to the next field. The last PCB field (or
   * the product label when no PCBs were resolved) fires Execute.
   */
  onScanEnter(event: Event, current: HTMLInputElement, next?: HTMLInputElement): void {
    event.preventDefault();
    if (current.value.trim() === '') {
      current.focus();
      return;
    }
    if (next) {
      next.focus();
      next.select();
    } else {
      void this.execute();
    }
  }

  /** Enter on the product label: go to the first PCB, or Execute if none. */
  onProductLabelEnter(event: Event, current: HTMLInputElement): void {
    event.preventDefault();
    if (current.value.trim() === '') {
      current.focus();
      return;
    }
    const firstPcb = this.pcbInputs?.first?.nativeElement;
    if (firstPcb) {
      firstPcb.focus();
      firstPcb.select();
    } else {
      void this.execute();
    }
  }

  /** Enter in PCB[i]: focus PCB[i+1], or Execute on the last one. */
  onPcbEnter(event: Event, current: HTMLInputElement, index: number): void {
    event.preventDefault();
    if (current.value.trim() === '') {
      current.focus();
      return;
    }
    const fields = this.pcbInputs?.toArray() ?? [];
    const next = fields[index + 1]?.nativeElement;
    if (next) {
      next.focus();
      next.select();
    } else {
      void this.execute();
    }
  }

  /** Keep the signal array in sync with an ngModel-bound PCB input. */
  onPcbValueChange(value: string, index: number): void {
    const updated = [...this.pcbSerials()];
    if (index < 0 || index >= updated.length) return;
    updated[index] = value;
    this.pcbSerials.set(updated);
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    void this.execute();
  }

  async execute(): Promise<void> {
    if (!this.canExecute()) {
      return;
    }

    this.loading.set(true);
    this.error.set(null);
    this.result.set(null);

    try {
      const result = await this.itac.runMerge({
        workOrder: this.workOrder().trim(),
        productLabel: this.productLabel().trim(),
        pcbSerials: this.pcbSerials().map((serial) => serial.trim())
      });
      this.result.set(result);
      // No success popup: the step table below IS the completion feedback.
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.loading.set(false);
    }
  }

  /** For @for track of PCB fields. */
  pcbTrack(index: number): number {
    return index;
  }
}
