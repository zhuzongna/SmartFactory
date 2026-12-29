import { PRESETS } from '../models/recipe-presets';
import { repairStationsForPlant } from '../models/repair-stations';
import { Injectable, inject } from '@angular/core';
import { ItacHttpService } from './itac-http.service';
import {
  ActivateWorkOrderRequestBody,
  ActivateWorkOrderResponse,
  CustomFunctionRequestBody,
  CustomFunctionResponse,
  getWorkOrderStationMap,
} from '../models/itac.models';


@Injectable({ providedIn: 'root' })
export class ProductionApiService {
  private readonly http = inject(ItacHttpService);

  /** Activates a work order (legacy: trActivateWorkOrder / handleActivateWorkOrder). */
  async activateWorkOrder(stationKey: string, workOrderNumber: string, processLayer: number): Promise<number> {
    const target = this.http.requirePlant();
    const plantId = target.plant.id;
    const stations = getWorkOrderStationMap(plantId);
    const stationNumber = stations[stationKey];

    if (!Object.hasOwn(stations, stationKey) || !stationNumber) {
      throw new Error(`Invalid station "${stationKey}" for plant ${plantId}`);
    }

    const session = await this.http.plantSession(target);
    const body: ActivateWorkOrderRequestBody = {
      sessionContext: session.sessionContext,
      stationNumber,
      workOrderNumber,
      serialNumber: -1,
      serialNumberPos: -1,
      processLayer,
      flag: 1
    };

    const response = await this.http.post<ActivateWorkOrderResponse>(session, 'trActivateWorkOrder', body);
    return response?.result?.return_value ?? -1;
  }

  /** Invokes a generic customFunction (legacy: customFunction / customFunctionPrinter). */
  async callCustomFunction(methodName: string, inArgs: (string | number)[], target = this.http.requirePlant()): Promise<CustomFunctionResponse['result']> {
    const plant = target.plant;
    const station = inArgs[0];
    const allowed = new Set([
      plant.loginStationNumber,
      ...Object.values(getWorkOrderStationMap(plant.id)),
      ...plant.stationGroups.flatMap(group => group.stations.map(item => item.number)),
      ...repairStationsForPlant(plant.id).map(item => item.number),
      ...PRESETS.filter(preset => preset.plantId === plant.id).flatMap(preset => preset.stations)
    ]);
    if (typeof station !== 'string' || !allowed.has(station)) {
      throw new Error('Station is not configured for plant ' + plant.id);
    }
    const session = await this.http.plantSession(target);
    const body: CustomFunctionRequestBody = {
      sessionContext: session.sessionContext,
      methodName,
      inArgs
    };

    const response = await this.http.post<CustomFunctionResponse>(session, 'customFunction', body);
    return response?.result ?? { return_value: -1, outArgs: [] };
  }
}
