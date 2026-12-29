import { ItacErrorService } from '../../core/services/itac-error.service';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProductionApiService } from '../../core/services/production-api.service';
import { PlantContextService } from '../../core/services/plant-context.service';
import { ToastService } from '../../core/ui/toast.service';
import { getWorkOrderStationMap } from '../../core/models/itac.models';

@Component({
  selector: 'app-work-order',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './work-order.component.html',
  styleUrl: './work-order.component.scss'
})
export class WorkOrderComponent {
  private readonly errors = inject(ItacErrorService);
  private readonly itac = inject(ProductionApiService);
  private readonly toast = inject(ToastService);
  readonly plantContext = inject(PlantContextService);

  /** Line keys come from the current plant's config (0480 / 0002 / 0530). */
  readonly stationKeys = computed(() =>
    Object.keys(getWorkOrderStationMap(this.plantContext.plant().id))
  );
  /** Default to the current plant's first configured line. */
  readonly stationKey = signal(
    Object.keys(getWorkOrderStationMap(this.plantContext.plant().id))[0] ?? ''
  );
  stationNumberFor(key: string): string {
    return getWorkOrderStationMap(this.plantContext.plant().id)[key];
  }

  readonly workOrder = signal('');
  readonly processLayer = signal(1);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);

  async activate(): Promise<void> {
    if (this.loading() || this.plantContext.unknownPlant()) return;
    const target = this.plantContext.resolution();
    const workOrder = this.workOrder().trim();
    if (!workOrder) {
      this.error.set('Please scan or enter a Work Order Number.');
      return;
    }

    this.loading.set(true);
    this.error.set(null);
    this.message.set(null);

    try {
      const returnValue = await this.itac.activateWorkOrder(this.stationKey(), workOrder, this.processLayer());
      if (returnValue === 0) {
        this.message.set(`Work order ${workOrder} activated successfully.`);
          this.toast.success('Work order activated', workOrder);
      } else {
        const text = await this.errors.getErrorText(returnValue, target);
        throw new Error(`iTAC returned ${returnValue}: ${text}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.error.set(message);
      this.toast.error('Work order activation failed', message);
    } finally {
      this.loading.set(false);
    }
  }
}
