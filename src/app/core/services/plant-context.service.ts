import { Injectable, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RoutesRecognized, NavigationCancel, NavigationError } from '@angular/router';
import { filter } from 'rxjs';
import { PlantProfile, PlantResolution } from '../models/plant.model';
import { findPlant, getDefaultPlant, normalizePlantId } from '../models/plant.config';

/**
 * The single query-parameter name that selects a plant.
 *
 * The integration tool (PIA) is configured with the URL template
 * `?plant={pro_plantId}`, where `{pro_plantId}` is a PIA placeholder that is
 * filled with the current plant's value (`0480`, `0002`, `0530`) at runtime.
 */
const PLANT_PARAM = 'plant';

/**
 * The plant currently being displayed.
 *
 * Scope of the design (first version, agreed with the customer):
 *   - the plant is chosen OUTSIDE the app (PIA's `urlTemplate` fills `?plant=`),
 *   - the user cannot switch plants inside the page,
 *   - switching = a new URL, which means a full reload anyway.
 *
 * Because of that this service is a READER, not a state machine: it listens to
 * navigation, parses the query string, and publishes the result. It deliberately
 * owns no plant dropdown and no persistence — a plant remembered in
 * localStorage would let one site's numbers appear under another site's URL.
 */
@Injectable({ providedIn: 'root' })
export class PlantContextService {
  private readonly router = inject(Router);

  private readonly resolutionSignal = signal<PlantResolution>(this.readFromRouter());
  private tracking = false;

  /** Full resolution result (plant + whether the URL asked for an unknown one). */
  readonly resolution = this.resolutionSignal.asReadonly();

  /** The plant in effect. Never null — falls back to the default site. */
  readonly plant = computed<PlantProfile>(() => this.resolutionSignal().plant);

  /** 'Jinan 0480' — what the top bar shows. */
  readonly displayName = computed<string>(() => {
    const current = this.plant();
    return `${current.name} ${current.id}`;
  });

  /** True when the URL carried a plant code we do not know. */
  readonly unknownPlant = computed<boolean>(() => this.resolutionSignal().unknown);

  /** True when the plant has no station numbers configured yet (none today). */
  readonly notConfigured = computed<boolean>(() => this.plant().stationGroups.length === 0);

  /**
   * Starts watching navigation.
   *
   * Called once from the AppComponent constructor. We cannot subscribe inside
   * the constructor here because injecting Router into an app-level service
   * during bootstrap and subscribing there is fine, but the initial read has to
   * happen for the first navigation too — `NavigationEnd` only fires later, so
   * the signal is seeded in the field initialiser above.
   */
  startTracking(): void {
    if (this.tracking) {
      return;
    }

    this.tracking = true;

    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd || event instanceof RoutesRecognized ||
        event instanceof NavigationCancel || event instanceof NavigationError))
      // Set the target before the new page initializes and restore it on cancelled navigation.
      .subscribe(event => {
        const raw = event instanceof RoutesRecognized
          ? event.state.root.queryParamMap.get(PLANT_PARAM) ?? ''
          : this.readRawFromUrl();
        this.syncPlant(raw);
      });
  }

  private syncPlant(raw: string): void {
    if (raw !== this.resolutionSignal().raw) this.resolutionSignal.set(this.readFromRouter(raw));
  }

  /**
   * Resolves the plant from the URL *at this instant*, before the router has
   * finished bootstrapping.
   *
   * Why not just `route.snapshot.queryParamMap`: on the very first load the
   * ActivatedRoute snapshot can be empty (the router has not resolved the
   * redirect yet), and reading it then would drop a perfectly good `?plant=`
   * and quietly show Jinan. `location.search` is the browser's own truth and
   * is available immediately.
   */
  private readFromRouter(raw = this.readRawFromUrl()): PlantResolution {
    const id = normalizePlantId(raw);

    if (raw === '') {
      return { plant: getDefaultPlant(), raw: '', unknown: false };
    }

    const match = id === '' ? undefined : findPlant(id);

    if (!match) {
      // Unknown code: show the default plant but flag it, so the page can say
      // "Plant 9999 is not configured" instead of pretending to be Jinan.
      return { plant: getDefaultPlant(), raw: raw.trim(), unknown: true };
    }

    return { plant: match, raw: raw.trim(), unknown: false };
  }

  private readRawFromUrl(): string {
    const search = typeof window === 'undefined' ? '' : window.location.search;
    return new URLSearchParams(search).get(PLANT_PARAM) ?? '';
  }

}
