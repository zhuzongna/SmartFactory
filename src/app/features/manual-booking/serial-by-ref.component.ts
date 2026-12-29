import { ItacErrorService } from '../../core/services/itac-error.service';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BookingApiService } from '../../core/services/booking-api.service';
import { ToastService } from '../../core/ui/toast.service';
import type { SerialByRefParams, SerialByRefRow } from '../../core/models/itac.models';

/**
 * trGetSerialNumberBySerialNumberRef — READ on the TEST iTAC.
 *
 * Resolves the whole panel from one serial. serialNumberRef is normally the
 * panel reference (first PCB, position 1), but any member PCB also works: iTAC
 * then returns -203 'Serial number is not a reference serial number' as a HINT
 * while still returning the full member array. So a negative return_value of
 * -203 must NOT block the result table.
 */
@Component({
  selector: 'app-serial-by-ref',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './serial-by-ref.component.html',
  styleUrl: './serial-by-ref.component.scss'
})
export class SerialByRefComponent {
  private readonly errors = inject(ItacErrorService);
  private readonly itac = inject(BookingApiService);
  private readonly toast = inject(ToastService);

  readonly stationNumber = signal('');
  readonly serialNumberRef = signal('');

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** -203 hint shown as a yellow warning while the result table still renders. */
  readonly warning = signal<string | null>(null);
  readonly returnValue = signal<number | null>(null);
  readonly rows = signal<SerialByRefRow[]>([]);

  readonly canSubmit = computed(
    () =>
      !this.loading() &&
      this.stationNumber().trim() !== '' &&
      this.serialNumberRef().trim() !== ''
  );

  async execute(): Promise<void> {
    if (!this.canSubmit()) {
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.warning.set(null);
    this.rows.set([]);
    this.returnValue.set(null);

    const params: SerialByRefParams = {
      stationNumber: this.stationNumber().trim(),
      serialNumberRef: this.serialNumberRef().trim()
    };

    try {
      const result = await this.itac.getSerialByRef(params);
      this.returnValue.set(result.returnValue);
      this.rows.set(result.rows);

      if (result.rows.length === 0) {
        // Nothing resolved — a genuine failure, resolve the code for the user.
        this.error.set(
          result.returnValue === -203
            ? 'No panel members returned for that serial number.'
            : await this.errors.getErrorTextTest(result.returnValue)
        );
        this.toast.error('Lookup failed', `${result.returnValue}`);
        return;
      }

      if (result.returnValue === -203) {
        // Hint only: the panel WAS resolved, show it with a yellow notice.
        this.warning.set('Serial number is not a reference serial number — showing the panel it belongs to.');
        this.toast.warning('Lookup completed with a hint', `${result.rows.length} PCB(s) returned`);
      } else if (result.returnValue < 0) {
        // Some other error code — rows came back, but surface the error too.
        this.error.set(await this.errors.getErrorTextTest(result.returnValue));
        this.toast.error('Lookup returned an error', `return_value ${result.returnValue}`);
      } else {
        this.toast.success('Lookup complete', `${result.rows.length} PCB(s) returned`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.error.set(message);
      this.toast.error('Lookup failed', message);
    } finally {
      this.loading.set(false);
    }
  }
}
