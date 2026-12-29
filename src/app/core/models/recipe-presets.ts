type PresetId = 'laser' | 'milling' | 'dispensing' | 'printer';

interface PresetField {
  key: string;
  label: string;
  placeholder: string;
}

export interface Preset {
  plantId?: string;
  id: PresetId;
  label: string;
  methodName: string;
  stations: string[];
  fields: PresetField[];
  buildArgs: (station: string, values: Partial<Record<string, string>>) => (string | number)[];
}

/** Presets mirror the recipe-creation forms of the legacy Custom Function page. */
export const PRESETS: Preset[] = [
  {
    id: 'laser',
    plantId: '0480',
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
    plantId: '0530',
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
    plantId: '0530',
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
      { key: 'station', label: 'STATION_NUMBER', placeholder: 'Station number' },
      { key: 'product', label: 'PRODUCT', placeholder: 'Enter product' },
      { key: 'paste0', label: 'Programm_PASTE_0', placeholder: 'Enter PASTE_0' },
      { key: 'paste1', label: 'Programm_PASTE_1', placeholder: 'Enter PASTE_1' }
    ],
    buildArgs: (station, v) => [
      v['station']?.trim() ?? '',
      v['product'] ?? '',
      'Programm_PASTE_0',
      v['paste0'] ?? '',
      'Programm_PASTE_1',
      v['paste1'] ?? ''
    ]
  }
];
