import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ItacService } from '../../core/services/itac.service';
import { ToastService } from '../../core/ui/toast.service';

type PresetId = 'laser' | 'milling' | 'dispensing' | 'printer';

interface PresetField {
  key: string;
  label: string;
  placeholder: string;
}

interface Preset {
  id: PresetId;
  label: string;
  methodName: string;
  stations: string[];
  fields: PresetField[];
  buildArgs: (station: string, values: Record<string, string>) => (string | number)[];
}

/** Presets mirror the recipe-creation forms of the legacy Custom Function page. */
const PRESETS: Preset[] = [
  {
    id: 'laser',
    label: 'Create laser recipe',
    methodName: 'RCImport.recipe',
    stations: ['048001100001', '048001600001'],
    fields: [
      { key: 'product', label: 'PRODUCT', placeholder: 'Enter product' },
      { key: 'panel', label: 'PANEL_PRODUCT', placeholder: 'Enter panel product' }
    ],
    buildArgs: (station, v) => [station, v['product'] ?? '', 'LASER_PROGRAM_TOP', v['panel'] ?? '']
  },
  {
    id: 'milling',
    label: 'Create milling recipe',
    methodName: 'RCImport.recipe',
    stations: ['05300200001', '05300200002'],
    fields: [
      { key: 'product', label: 'PRODUCT', placeholder: 'Enter product' },
      { key: 'program', label: 'MILLING_Program', placeholder: 'Enter program name' }
    ],
    buildArgs: (station, v) => [station, v['product'] ?? '', 'MILLING_Program', v['program'] ?? '']
  },
  {
    id: 'dispensing',
    label: 'Create dispensing recipe',
    methodName: 'RCImport.recipe',
    stations: ['05300240001'],
    fields: [
      { key: 'product', label: 'PRODUCT', placeholder: 'Enter product' },
      { key: 'program', label: 'DISPENSING_Program', placeholder: 'Enter program name' }
    ],
    buildArgs: (station, v) => [station, v['product'] ?? '', 'DISPENSING_Program', v['program'] ?? '']
  },
  {
    id: 'printer',
    label: 'Create printer recipe',
    methodName: 'RCImport.recipe',
    stations: [],
    fields: [
      { key: 'station', label: 'STATION_NUMBER', placeholder: 'e.g. 05300120001' },
      { key: 'product', label: 'PRODUCT', placeholder: 'Enter product' },
      { key: 'paste0', label: 'Programm_PASTE_0', placeholder: 'Enter PASTE_0' },
      { key: 'paste1', label: 'Programm_PASTE_1', placeholder: 'Enter PASTE_1' }
    ],
    buildArgs: (station, v) => [
      v['station'] ?? '',
      v['product'] ?? '',
      'Programm_PASTE_0',
      v['paste0'] ?? '',
      'Programm_PASTE_1',
      v['paste1'] ?? ''
    ]
  }
];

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
  private readonly itac = inject(ItacService);
  private readonly toast = inject(ToastService);

  readonly presets = PRESETS;
  readonly presetId = signal<PresetId>('laser');
  readonly values = signal<Record<string, string>>({});
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly results = signal<ExecResult[]>([]);

  get currentPreset(): Preset {
    return PRESETS.find((p) => p.id === this.presetId()) ?? PRESETS[0];
  }

  async execute(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    this.results.set([]);

    const preset = this.currentPreset;
    const stations = preset.stations.length ? preset.stations : [''];
    const collected: ExecResult[] = [];

    try {
      for (const station of stations) {
        const args = preset.buildArgs(station, this.values());
        const result = await this.itac.callCustomFunction(preset.methodName, args);
        const returnValue = result?.return_value ?? -1;
        const text = returnValue === 0 ? 'Success' : await this.itac.getErrorText(returnValue);
        collected.push({
          station: station || (this.values()['station'] ?? ''),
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
