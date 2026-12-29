import { PlantContextService } from '../../core/services/plant-context.service';
import { PRESETS, Preset } from '../../core/models/recipe-presets';
import { ItacErrorService } from '../../core/services/itac-error.service';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProductionApiService } from '../../core/services/production-api.service';
import { ToastService } from '../../core/ui/toast.service';

interface ExecResult {
  station: string;
  returnValue: number;
  text: string;
  outArgs: string[];
}

@Component({
  selector: 'app-custom-function',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './custom-function.component.html',
  styleUrl: './custom-function.component.scss'
})
export class CustomFunctionComponent {
  private readonly errors = inject(ItacErrorService);
  private readonly itac = inject(ProductionApiService);
  private readonly toast = inject(ToastService);

  readonly plants = inject(PlantContextService);
  readonly presets = PRESETS.filter(preset => !preset.plantId || preset.plantId === this.plants.plant().id);
  readonly presetId = signal(this.presets[0].id);
  readonly values = signal<Partial<Record<string, string>>>({});
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly results = signal<ExecResult[]>([]);

  get currentPreset(): Preset {
    return this.presets.find((p) => p.id === this.presetId()) ?? this.presets[0];
  }

  async execute(): Promise<void> {
    if (this.loading() || this.plants.unknownPlant()) return;
    const target = this.plants.resolution();
    const values = { ...this.values() };
    this.loading.set(true);
    this.error.set(null);
    this.results.set([]);

    const preset = this.currentPreset;
    const stations = preset.stations.length ? preset.stations : [''];
    const collected: ExecResult[] = [];

    try {
      for (const station of stations) {
        const args = preset.buildArgs(station, values);
        const result = await this.itac.callCustomFunction(preset.methodName, args, target);
        const returnValue = result?.return_value ?? -1;
        const text = returnValue === 0 ? 'Success' : await this.errors.getErrorText(returnValue, target);
        collected.push({
          station: String(args[0]),
          returnValue,
          text,
          outArgs: (result?.outArgs ?? []).map(String)
        });
      }
      this.results.set(collected);
      const failed = collected.filter((item) => item.returnValue !== 0).length;
      if (failed === 0) {
        this.toast.success('Custom function executed', `${collected.length} station(s) succeeded`);
      } else {
        this.toast.warning('Custom function completed with errors', `${failed} of ${collected.length} station(s) failed`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.error.set(message);
      this.toast.error('Custom function failed', message);
    } finally {
      this.loading.set(false);
    }
  }

  updateValue(key: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    this.values.update((v) => ({ ...v, [key]: input.value }));
  }
}
