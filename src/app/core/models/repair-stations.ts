/**
 * Repair station catalogue for the Booking History Repair popup.
 *
 * Deliberately SEPARATE from plant.config.ts: those stations feed the KPI
 * dashboard, while these are the machines an operator may pick to book a
 * repair. The two lists are not identical (e.g. Sofia ICT 2 and Scharnhausen
 * 0206... stations are repair-only), so never derive one from the other.
 */
export interface RepairStation {
  /** Operator-facing machine name shown on the card. */
  label: string;
  /** iTAC station number shown under the label and used for later booking. */
  number: string;
}

const JINAN_REPAIR_STATIONS: RepairStation[] = [
  { label: 'Digitaltest ICT-1 MTS30', number: '048001800001' },
  { label: 'Digitaltest ICT-2 MTS300', number: '048001800002' },
  { label: 'TRI ICT-3 TR5001', number: '048001800003' }
];

const SOFIA_REPAIR_STATIONS: RepairStation[] = [
  { label: 'Repair Station 1', number: '05300192007' },
  { label: 'Repair Station 2 - Not used', number: '05300192002' },
  { label: 'Repair Station 3 - Not used', number: '05300192003' },
  { label: 'VI AOI Line 2', number: '05300160002' },
  { label: 'VI AOI Line 3', number: '05300160003' },
];

const SCHARNHAUSEN_REPAIR_STATIONS: RepairStation[] = [
  { label: 'Verheiratung CPX ICT 3', number: '02060028' },
  { label: 'Verheiratung CPX ICT 14', number: '02060095' }
];

const REPAIR_STATIONS_BY_PLANT: Record<string, RepairStation[]> = {
  '0480': JINAN_REPAIR_STATIONS,
  '0530': SOFIA_REPAIR_STATIONS,
  '0002': SCHARNHAUSEN_REPAIR_STATIONS
};

/** Repair stations for the active plant; empty when the site has no list. */
export function repairStationsForPlant(plantId: string): RepairStation[] {
  return REPAIR_STATIONS_BY_PLANT[plantId] ?? [];
}
