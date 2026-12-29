import { Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { KpiApiService } from '../../core/services/kpi-api.service';
import { PlantContextService } from '../../core/services/plant-context.service';
import { ToastService } from '../../core/ui/toast.service';
import { KpiResult, StationProduct } from '../../core/models/itac.models';
import { DashboardStation, StationGroup } from '../../core/models/stations';
import {
  DEFAULT_KPI_THRESHOLDS,
  KpiState,
  KpiThresholds,
  formatInteger,
  kpiState
} from '../../core/utils/kpi-format';
import { formatPlantClock } from '../../core/utils/plant-time';
import { KpiViewMode, KpiWindow, resolveKpiWindow } from '../../core/utils/shift-time';
import { SupportService, SupportRequest, SupportPriority } from '../../core/services/support.service';
/** Everything one line-card shows, kept per station. */
interface CardState {
  kpi: KpiResult | null;
  /** "1203-0417 Board controller (WO 4711)" — '' when no active work order. */
  productText: string;
  /** CONDITION_DESC from the state station. */
  conditionText: string;
  /** True when trGetMultiStationSettings failed outright (vs returned no row). */
  settingsUnavailable: boolean;
  loading: boolean;
  error: string | null;
}

/** One labelled number on the card. */
interface KpiCell {
  /* Labels follow the Festo type sheet: words in mixed case ("Pass",
     "Yield"), acronyms keep capitals ("FPY"). */
  label: string;
  display: string;
  unit: string;
  /** Rate cells carry the 50/90 state; count cells stay null. */
  state: KpiState | null;
  /** FPY alone keeps the state colour — every other card text is black. */
  accent?: boolean;
}

/** What the template needs for one card, flattened from CardState. */
interface CardView {
  supportMetrics: Pick<SupportRequest, 'fpy' | 'yieldRate' | 'passCount' | 'firstPassCount' | 'totalCount'> | null;
  station: DashboardStation;
  loading: boolean;
  error: string | null;
  hasData: boolean;
  /** Card-header background: the FPY classification. */
  headerState: KpiState;
  /** Condition line text; '' hides the line (station without a state feed). */
  conditionDisplay: string;
  /** Empty string hides the product line. */
  productDisplay: string;
  /** FPY / YIELD — the hero pair, big and state-coloured. */
  rates: KpiCell[];
  /** PASS / FIRST PASS / TOTAL — key-value rows below the hero. */
  counts: KpiCell[];
}

/**
 * FPY dashboard for the configured lines — the Angular rewrite of
 * `dashboardCode/angular-cn.js` + `dashJinan.html`.
 *
 * Scope:
 *   - a card WALL: one card per configured line, no Station dropdown
 *     (a dropdown with one entry is a fake choice; with eight it is a chore)
 *   - 5 indicators (PASS / FIRST PASS / TOTAL / FPY / YIELD), no OEE, no donut
 *   - fixed time windows (last hour / last shift / last week), no From-To inputs
 *   - ONE colour rule (50/90, kpiState) for every window, on the FPY/YIELD
 *     numbers and the card-header background
 */
@Component({
  selector: 'app-kpi-dashboard',
  standalone: true,
  imports: [],
  templateUrl: './kpi-dashboard.component.html',
  styleUrl: './kpi-dashboard.component.scss'
})
export class KpiDashboardComponent implements OnInit, OnDestroy {
  /** Legacy REFRESH_MS: a wall-mounted board has to keep itself current. */
  private static readonly REFRESH_MS = 15 * 60 * 1000;

  private readonly itac = inject(KpiApiService);
  private readonly toast = inject(ToastService);
  readonly plantContext = inject(PlantContextService);
  private readonly support = inject(SupportService);

  /**
   * Support mailboxes per plant — maintained in code, keyed by the 4-digit
   * plant id from the URL. Test phase: every plant routes to the same engineer;
   * later add colleague addresses to the array and they all go into "To".
   */
  private static readonly SUPPORT_RECIPIENTS: Record<string, string[]> = {
    '0480': ['zongna.zhu@festo.com'],
    '0530': ['zongna.zhu@festo.com'],
    '0002': ['zongna.zhu@festo.com']
  };

  /** Card whose "Request support" opened the dialog; null means closed. */
  readonly supportTarget = signal<CardView | null>(null);
  /** Operator-selected urgency marker; only labels the mail, never changes delivery. */
  readonly supportPriority = signal<SupportPriority>('Normal');
  readonly supportPriorities: readonly SupportPriority[] = ['Normal', 'High', 'Low'];
  /** Optional operator note appended to the mail body. */
  readonly supportNote = signal('');
  /** True while the POST is in flight — blocks double submits. */
  readonly supportSending = signal(false);

  /**
   * Station groups come from the plant profile, not from a module constant.
   *
   * Several groups (Sofia: AOI | ICT) show ONE wall at a time behind a
   * segmented switcher — 19 cards on one screen is not a wall board. A single
   * group (Jinan) renders as one plain wall with no switcher at all.
   *
   * A plant with NO groups (none today) is a first-class state: the template
   * shows "not configured" instead of falling back to Jinan's lines, because
   * showing another factory's live numbers on a board labelled with this
   * factory's name is the one failure nobody would catch by eye.
   */
  readonly stationGroups = computed<StationGroup[]>(() => this.plantContext.plant().stationGroups);

  /** The switcher is data-driven: two or more groups, never a per-plant flag. */
  readonly showGroupSwitcher = computed<boolean>(() => this.stationGroups().length >= 2);

  /** Selected group key; '' falls through to the first group (single-group plants). */
  private readonly activeGroupKey = signal('');

  readonly activeGroup = computed<StationGroup | undefined>(
    () => this.stationGroups().find((group) => group.key === this.activeGroupKey()) ?? this.stationGroups()[0]
  );

  /** Cards to render: the active group's stations, in catalogue order. */
  readonly stations = computed<DashboardStation[]>(() => this.activeGroup()?.stations ?? []);

  /**
   * Card size tier, keyed off how many stations the wall has to fit.
   *
   * A 2-card wall (Jinan) should use the wall: big tiles, big numbers, readable
   * from across the floor. The same tile size on Sofia's 8 lines would mean
   * scrolling past half-metre cards. So the grid carries a data-density and the
   * stylesheet scales the whole wall — no fixed 400×500 px that is either too
   * small alone or too big in a full line-up.
   */
  readonly density = computed<'roomy' | 'standard' | 'compact'>(() => {
    const count = this.stations().length;
    if (count <= 2) {
      return 'roomy';
    }
    return count <= 5 ? 'standard' : 'compact';
  });

  readonly viewModes: { key: KpiViewMode; label: string }[] = [
    { key: 'lastHour', label: 'Last hour' },
    { key: 'last8h', label: 'Last 8 hours' },
    { key: 'lastShift', label: 'Last shift' },
    { key: 'lastWeek', label: 'Last week' }
  ];

  readonly viewMode = signal<KpiViewMode>('lastHour');

  /** Per-station fetch state, keyed by station number. */
  private readonly cardStates = signal<Record<string, CardState>>({});

  /** Global gate for the header button; cards carry their own loading flag. */
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly lastUpdated = signal('—');
  readonly windowLabel = signal('—');

  /** One view model per configured station, in catalogue order. */
  readonly cardViews = computed<CardView[]>(() => {
    const states = this.cardStates();
    return this.stations().map((station) => this.buildCardView(station, states[station.number]));
  });

  /** Page subtitle. Product/work-order text lives on the cards now. */
  readonly subtitle = computed<string>(() => {
    if (this.plantContext.notConfigured()) {
      return `${this.plantContext.displayName()} is not configured yet`;
    }

    if (this.showGroupSwitcher()) {
      return `First pass yield and output — ${this.activeGroup()?.label ?? ''}`;
    }

    return '';
  });

  /**
   * Why the card area is empty, or null when there is nothing to explain.
   *
   * Three distinct states, deliberately worded differently because the fix
   * differs: a bad plant code in the integration config, a plant whose stations
   * have not been gathered yet — or simply no data in the chosen window
   * (which is handled per card, not here).
   */
  readonly blockedReason = computed<string | null>(() => {
    if (this.plantContext.unknownPlant()) {
      const raw = this.plantContext.resolution().raw;
      return `Plant "${raw}" is not configured. Add it to plant.config.ts, or check the URL your integration tool generates.`;
    }

    if (this.plantContext.notConfigured()) {
      return `${this.plantContext.plant().name} (${this.plantContext.plant().id}) has no station numbers yet, so there is nothing to query. The plant is recognised — only its iTAC station list is missing.`;
    }

    return null;
  });

  /** Colour gates for the current plant (default: the unified 50/90 bands). */
  private readonly thresholds = computed<KpiThresholds>(
    () => this.plantContext.plant().kpiThresholds ?? DEFAULT_KPI_THRESHOLDS
  );

  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  /** A change arrived while a request was in flight — run once more after it. */
  private refreshQueued = false;

  ngOnInit(): void {
    void this.refreshAll();

    // No timer for an unconfigured plant: there is nothing to poll, and a
    // 15-minute retry against a placeholder URL would just log failures.
    if (!this.plantContext.notConfigured() && !this.plantContext.unknownPlant()) {
      this.refreshTimer = setInterval(() => void this.refreshAll(), KpiDashboardComponent.REFRESH_MS);
    }
  }

  ngOnDestroy(): void {
    if (this.refreshTimer !== null) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  /**
   * Refresh every card in parallel.
   *
   * Concurrency, two separate problems (same as the legacy single-card flow):
   *
   * 1. Re-entrancy. The 15-minute timer and a manual click can collide. Without
   *    a guard the first response to arrive flips `loading` off while the
   *    second is still in flight, so the operator sees final-looking numbers
   *    that are actually still loading.
   *
   * 2. Dropped changes. If the operator switches the time window while a
   *    request is in flight, silently returning would leave the mode changed
   *    but the data stale. So a skipped call is remembered and replayed once
   *    the current one settles.
   *
   * Per-Station: one failing station must not blank its neighbours, so each
   * card settles independently and only "every card failed" earns a toast.
   */
  async refreshAll(): Promise<void> {
    // Nothing to ask: an unconfigured plant has no station to query. Bailing
    // out BEFORE the loading flag means the page settles into a plain
    // explanation instead of an error toast every 15 minutes.
    if (this.blockedReason() !== null || this.stations().length === 0) {
      return;
    }

    if (this.loading()) {
      this.refreshQueued = true;
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    const requestedMode = this.viewMode();
    const timeZone = this.plantContext.plant().timeZone;

    try {
      const window = resolveKpiWindow(requestedMode, timeZone);
      this.windowLabel.set(window.label);

      const results = await Promise.allSettled(
        this.stations().map((station) => this.refreshCard(station, window, requestedMode))
      );

      // Stale answer: a queued refresh is already on its way with the new mode.
      if (requestedMode !== this.viewMode()) {
        return;
      }

      const succeeded = results.filter((result) => result.status === 'fulfilled').length;

      if (succeeded === 0) {
        const firstFailure = results.find((result) => result.status === 'rejected');
        const reason = firstFailure && firstFailure.status === 'rejected' ? firstFailure.reason : 'KPI request failed';
        const message = reason instanceof Error ? reason.message : String(reason);
        this.error.set(message);
        this.toast.error('KPI request failed', message);
      }

      if (succeeded > 0) {
        this.lastUpdated.set(formatPlantClock(Date.now(), timeZone));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.error.set(message);
      this.toast.error('KPI request failed', message);
    } finally {
      this.loading.set(false);

      if (this.refreshQueued) {
        this.refreshQueued = false;
        void this.refreshAll();
      }
    }
  }

  onViewModeChange(mode: KpiViewMode): void {
    if (mode === this.viewMode()) {
      return;
    }

    this.viewMode.set(mode);

    // Numbers from the previous window are worse than blank cards: clear
    // first, then refetch.
    this.cardStates.set({});
    void this.refreshAll();
  }

  onGroupChange(key: string): void {
    if (key === this.activeGroup()?.key) {
      return;
    }

    this.activeGroupKey.set(key);

    // Cards from the other group are worse than blank cards: clear first, then
    // refetch — same rule as onViewModeChange. In-flight replies from the old
    // group land on station numbers that are no longer rendered, so they
    // cannot repaint the new wall.
    this.cardStates.set({});
    void this.refreshAll();
  }

  /**
   * Fetch one station's card content.
   *
   * The KPI call *is* the card. Settings and condition are decoration: a
   * failure there must not blank the numbers the operator came to read, so
   * only a KPI failure marks the card as errored (and rejects, so refreshAll
   * can tell "one card down" from "the whole board is down").
   */
  private async refreshCard(station: DashboardStation, window: KpiWindow, requestedMode: KpiViewMode): Promise<void> {
    this.patchCard(station.number, { loading: true, error: null });

    const [kpiResult, productResult, conditionResult] = await Promise.allSettled([
      this.itac.getKpi(station.number, window.from, window.to),
      this.itac.getStationProduct(station.number),
      // ICT 1 has no state feed: skip the call instead of asking '' — the card
      // then shows no condition line at all (see buildCardView).
      station.conditionStationNumber
        ? this.itac.getStationCondition(station.conditionStationNumber)
        : Promise.resolve('')
    ]);

    // Stale answer: the window changed mid-flight and onViewModeChange already
    // cleared the board for the next round — do not repaint with old-window data.
    if (requestedMode !== this.viewMode()) {
      return;
    }

    if (kpiResult.status === 'rejected') {
      const reason = kpiResult.reason;
      const message = reason instanceof Error ? reason.message : String(reason);
      this.patchCard(station.number, { loading: false, error: message });
      throw new Error(message);
    }

    this.patchCard(station.number, {
      loading: false,
      error: null,
      kpi: kpiResult.value,
      settingsUnavailable: productResult.status === 'rejected',
      productText: this.buildProductText(productResult),
      conditionText: conditionResult.status === 'fulfilled' ? conditionResult.value : ''
    });
  }

  private patchCard(stationNumber: string, patch: Partial<CardState>): void {
    this.cardStates.update((states) => ({
      ...states,
      [stationNumber]: { ...(states[stationNumber] ?? KpiDashboardComponent.emptyCard()), ...patch }
    }));
  }

  private static emptyCard(): CardState {
    return {
      kpi: null,
      productText: '',
      conditionText: '',
      settingsUnavailable: false,
      loading: false,
      error: null
    };
  }
  /** Open the confirmation dialog for a card whose FPY is below the green gate. */
  requestSupport(card: CardView): void {
    if (this.supportSending() || !card.supportMetrics) {
      return;
    }
    this.supportNote.set('');
    this.supportPriority.set('Normal');
    this.supportTarget.set(card);
  }

  /** Recipients for the plant currently on screen; empty array when unknown. */
  private recipientsForPlant(): string[] {
    const id = this.plantContext.plant().id;
    return [...(KpiDashboardComponent.SUPPORT_RECIPIENTS[id] ?? [])];
  }

  /** Actually POST the confirmed request. Guarded against double clicks. */
  confirmSupport(): void {
    const card = this.supportTarget();
    if (!card?.supportMetrics || this.supportSending()) {
      return;
    }

    this.supportSending.set(true);

    const body: SupportRequest = {
      line: card.station.label,
      station: card.station.number,
      ...card.supportMetrics,
      recipients: this.recipientsForPlant(),
      priority: this.supportPriority(),
      note: this.supportNote().trim() || undefined,
      requestedBy: 'operator',
      kpiPeriod: this.viewMode(),
      condition: card.conditionDisplay || '(none)',
      product: card.productDisplay || '(none)'
    };

    this.support.requestSupport(body).subscribe({
      next: (res) => {
        this.supportSending.set(false);
        this.supportTarget.set(null);
        this.toast.success(`Support requested — ${res.requestId}`);
      },
      error: (err) => {
        this.supportSending.set(false);
        // Keep the dialog open on failure so the operator can retry.
        this.toast.error(err.error?.title ?? 'Support request failed');
      }
    });
  }

  cancelSupport(): void {
    if (this.supportSending()) {
      return;
    }
    this.supportTarget.set(null);
    this.supportNote.set('');
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.cancelSupport();
  }

  /** The support endpoint requires all five metrics as numbers. */
  private supportMetrics(kpi: KpiResult | null): CardView['supportMetrics'] {
    if (!kpi) return null;
    const { firstPassYield, yieldRate, quantityPass, quantityPassFpy, quantityTotal } = kpi;
    if (firstPassYield === null || yieldRate === null || quantityPass === null ||
        quantityPassFpy === null || quantityTotal === null) {
      return null;
    }
    return {
      fpy: firstPassYield,
      yieldRate,
      passCount: quantityPass,
      firstPassCount: quantityPassFpy,
      totalCount: quantityTotal
    };
  }

  private buildCardView(station: DashboardStation, state: CardState | undefined): CardView {
    const card = state ?? KpiDashboardComponent.emptyCard();
    const kpi = card.kpi;
    const thresholds = this.thresholds();
    const rate = (label: string, value: number | null, accent = false): KpiCell => ({
      label,
      display: value === null ? '—' : value.toFixed(2),
      unit: value === null ? '' : '%',
      state: kpiState(kpi?.quantityTotal ?? null, value, thresholds),
      accent
    });
    const fpy = rate('FPY', kpi?.firstPassYield ?? null, true);

    return {
      station,
      supportMetrics: this.supportMetrics(kpi),
      loading: card.loading,
      error: card.error,
      hasData: kpi !== null,
      headerState: fpy.state ?? 'idle',
      // No state feed configured (ICT 1): hide the line instead of claiming
      // "State unknown" about a machine nobody asked about.
      conditionDisplay: station.conditionStationNumber ? card.conditionText || 'State unknown' : '',
      // Settings failing outright is worth saying; "asked, no work order" is not.
      productDisplay: card.settingsUnavailable ? 'No active work order found for the station' : card.productText,
      // Hero pair first (big numbers), compact count rows below. FPY is the
      // accent cell: its value takes the card's 50/90 colour; everything
      // else on the card is black per the type sheet.
      rates: [fpy, rate('Yield', kpi?.yieldRate ?? null)],
      counts: [
        { label: 'Pass', display: formatInteger(kpi?.quantityPass ?? null), unit: '', state: null },
        { label: 'First pass', display: formatInteger(kpi?.quantityPassFpy ?? null), unit: '', state: null },
        { label: 'Total', display: formatInteger(kpi?.quantityTotal ?? null), unit: '', state: null }
      ]
    };
  }

  /**
   * "1203-0417 Board controller (WO 4711)" — same shape as the legacy
   * getStationSettingProduct(). Empty string means "asked, no active work
   * order"; the card then simply omits the product line rather than printing
   * a blank one.
   */
  private buildProductText(result: PromiseSettledResult<StationProduct | null>): string {
    if (result.status !== 'fulfilled') {
      return '';
    }

    const row = result.value;

    if (!row || row.partNumber === '') {
      return '';
    }

    const head = [row.partNumber, row.partDesc].filter((part) => part !== '').join(' ');

    return row.workOrderNumber === '' ? head : `${head} (WO ${row.workOrderNumber})`;
  }
}
