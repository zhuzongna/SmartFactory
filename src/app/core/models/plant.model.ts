import { KpiThresholds } from '../utils/kpi-format';
import { StationGroup } from './stations';

/**
 * One factory ("plant") the dashboard can display.
 *
 * Why a config object per plant instead of branching on the id inside the
 * components: the three sites differ in MORE than their station numbers —
 * different iTAC backends, different station catalogues, different target
 * yields. Every one of those differences belongs in data, so adding another
 * site later is a new literal in `plant.config.ts` rather than a new `@if`.
 *
 * `stationGroups` being EMPTY is meaningful, not an oversight: a plant whose
 * station numbers are not confirmed yet must render a "not configured" hint
 * for an empty group list instead of silently querying Jinan's stations
 * (which is what would happen if we fell back to the default list — and it
 * would show another factory's real numbers, the worst possible failure mode
 * on a wall-mounted board).
 */
export interface PlantProfile {
  /** 4-digit site code. Always zero-padded: '0480', not '480'. */
  id: string;
  /** Site name as shown in the top bar, without the number. */
  name: string;
  /** ISO 3166-1 alpha-2, used for the `locale` we hand to iTAC. */
  country: string;
  /** IANA time zone for production dates and dashboard timestamps. */
  timeZone: string;
  /**
   * iTAC REST action endpoint for THIS plant, including the
   * `/imsapi/rest/actions` suffix — e.g. '/mes/imsapi/rest/actions'.
   *
   * Full URL rather than a bare prefix because each plant sits behind its own
   * reverse-proxy path; the proxy (IIS / nginx) decides which physical iTAC a
   * path maps to, so the frontend only has to pick the right path.
   */
  itacBaseUrl: string;
  /** Station used for regLogin at this plant. */
  loginStationNumber: string;
  /**
   * KPI Dashboard stations, grouped. One group (Jinan) = one wall and no
   * switcher; several groups (Sofia: AOI | ICT) = a segmented switcher with
   * one wall at a time. Empty = this plant is not configured yet.
   */
  stationGroups: StationGroup[];
  /**
   * Optional colour gates for the FPY / YIELD numbers and the card-header
   * background. Omitted = DEFAULT_KPI_THRESHOLDS (the unified 50 / 90 bands
   * from the legacy dashboard), which is what every plant uses today.
   */
  kpiThresholds?: KpiThresholds;
  /** iTAC session locale for this plant (e.g. 'en_EN', 'de_DE'). */
  locale: string;
}

/** Result of parsing `?plant=` — separates "no plant given" from "bad value". */
export interface PlantResolution {
  /** The resolved plant. Falls back to the defa
   * ult when nothing usable is given. */
  plant: PlantProfile;
  /** The raw, unparsed value from the URL, '' when absent. */
  raw: string;
  /**
   * True when a non-empty `plant` was supplied but no profile matches it.
   * The UI should say so — showing Jinan's numbers under a Sofia URL is a lie.
   */
  unknown: boolean;
}
