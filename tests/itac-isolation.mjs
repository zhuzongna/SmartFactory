import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';

await mkdir('.angular', { recursive: true });
await build({
  stdin: {
    contents: `
      import '@angular/compiler';
      export { Injector, signal, runInInjectionContext } from '@angular/core';
      export { MergeClientComponent } from './src/app/features/merge-client/merge-client.component';
      export { SerialCheckComponent } from './src/app/features/serial-check/serial-check.component';
      export { SerialApiService } from './src/app/core/services/serial-api.service';
      export { ToastService } from './src/app/core/ui/toast.service';
      export { ActivatedRoute, Router } from '@angular/router';
      export { SERIAL_BOOKING_REQUEST_KEYS, SERIAL_MEASURE_KEYS } from './src/app/core/models/itac.models';
      export { resolveKpiWindow } from './src/app/core/utils/shift-time';
      export { KpiDashboardComponent } from './src/app/features/kpi-dashboard/kpi-dashboard.component';
      export { KpiApiService } from './src/app/core/services/kpi-api.service';
      export { SupportService } from './src/app/core/services/support.service';
      export { BomApiService } from './src/app/core/services/bom-api.service';
      export { HttpClient } from '@angular/common/http';
      export { PlantContextService } from './src/app/core/services/plant-context.service';
      export { findPlant } from './src/app/core/models/plant.config';
      export { ItacErrorService } from './src/app/core/services/itac-error.service';
      export { ItacHttpService } from './src/app/core/services/itac-http.service';
      export { ProductionApiService } from './src/app/core/services/production-api.service';
      export { BookingApiService } from './src/app/core/services/booking-api.service';
      export { MergeWorkflowService } from './src/app/core/services/merge-workflow.service';
    `,
    resolveDir: process.cwd()
  },
  outfile: '.angular/isolation.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external'
});
const api = await import('../.angular/isolation.mjs');
const { of, Subject } = await import('rxjs');

function setup(id = '0480', returnCodes = {}) {
  const cache = new Map();
  globalThis.localStorage = {
    getItem: key => cache.get(key) ?? null,
    setItem: (key, value) => cache.set(key, value),
    removeItem: key => cache.delete(key)
  };
  const resolution = api.signal(null);
  function select(raw) {
    const plant = api.findPlant(raw);
    resolution.set({ raw, plant: plant ?? api.findPlant('0480'), unknown: !plant });
  }
  select(id);
  const calls = [];
  const logins = [];
  const http = {
    post(url, body) {
      calls.push({ url, body });
      if (url.endsWith('/regLogin')) {
        const login = new Subject();
        logins.push(login);
        return login;
      }
      return of({ result: { return_value: returnCodes[url.split('/').pop()] ?? 0 } });
    }
  };
  const injector = api.Injector.create({ providers: [
    { provide: api.HttpClient, useValue: http },
    { provide: api.PlantContextService, useValue: { resolution } },
    api.ItacErrorService, api.ItacHttpService, api.ProductionApiService, api.BookingApiService, api.MergeWorkflowService
  ] });
  const login = (index, sessionId) => logins[index].next({
    result: { sessionContext: { sessionId, persId: '7', locale: 'en_EN' } }
  });
  return {
    resolution, select, calls, login, production: injector.get(api.ProductionApiService),
    booking: injector.get(api.BookingApiService), merge: injector.get(api.MergeWorkflowService)
  };
}

test('unknown plant and foreign stations fail before login', async () => {
  const { production, calls, select } = setup('9999');
  await assert.rejects(production.activateWorkOrder('Line1', 'WO', 1), /Unknown plant/);
  select('0530');
  await assert.rejects(production.callCustomFunction('RCImport.recipe', ['048001100001']), /Station/);
  await assert.rejects(production.activateWorkOrder('constructor', 'WO', 1), /Invalid station/);
  assert.equal(calls.length, 0);
});

test('pending logins are shared only within a plant and stale writes stop', async () => {
  const { production, calls, select, login } = setup();
  const first = production.activateWorkOrder('Line1', 'A', 1);
  const second = production.activateWorkOrder('Line2', 'B', 1);
  select('0530');
  const third = production.activateWorkOrder('Line1', 'C', 1);
  assert.equal(calls.length, 2);
  login(1, 'sofia');
  assert.equal(await third, 0);
  login(0, 'jinan');
  await assert.rejects(first, /Plant changed/);
  await assert.rejects(second, /Plant changed/);
  assert.equal(calls.length, 3);
  assert.match(calls[2].url, /^\/mes-sofia\/.*trActivateWorkOrder$/);
  assert.equal(calls[2].body.stationNumber, '05300120003');
  assert.equal(calls[2].body.sessionContext.sessionId, 'sofia');
  select('0480');
  await production.activateWorkOrder('Line1', 'D', 1);
  assert.equal(calls[3].body.sessionContext.sessionId, 'jinan');
  assert.match(calls[3].url, /^\/mes\//);
});

test('German station uses its configured number and recipe batches stop on plant changes', async () => {
  const { production, calls, select, login, resolution } = setup('0002');
  const write = production.activateWorkOrder('Line1', 'WO', 1);
  login(0, 'german');
  await write;
  assert.equal(calls[1].body.stationNumber, '01020020');
  assert.match(calls[1].url, /^\/mes-german\//);
  select('0530');
  const target = resolution();
  const recipe = production.callCustomFunction('RCImport.recipe', ['05300200001']);
  login(1, 'sofia');
  await recipe;
  select('0480');
  await assert.rejects(production.callCustomFunction('RCImport.recipe', ['05300200002'], target), /Plant changed/);
  assert.match(calls[3].url, /^\/mes-sofia\/.*customFunction$/);
});

test('manual booking and merge use the test endpoint and full test session', async () => {
  const { booking, merge, calls, login } = setup('0530');
  const upload = booking.uploadState({ stationNumber: '048001100001', serialNumberRef: 'S' });
  login(0, 'test');
  await upload;
  const result = await merge.runMerge({ workOrder: 'WO', productLabel: 'P', pcbSerials: ['PCB'] });
  assert.equal(result.success, true);
  assert.ok(calls.every(call => call.url.startsWith('/mes-test/')));
  assert.equal(calls.filter(call => call.url.endsWith('/regLogin')).length, 1);
  assert.equal(calls[1].body.sessionContext.persId, '7');
});

function mergeForm(bom) {
  const runs = [];
  const injector = api.Injector.create({ providers: [
    { provide: api.BomApiService, useValue: bom },
    { provide: api.MergeWorkflowService, useValue: {
      runMerge: params => {
        runs.push(params);
        return { success: true, steps: [], failedStep: null };
      }
    } }
  ] });
  const form = api.runInInjectionContext(injector, () => new api.MergeClientComponent());
  const enter = () => form.onWorkOrderEnter(new Event('keydown'), { focus() {}, select() {} });
  return { form, runs, enter };
}

test('editing the order invalidates its scans and requires a fresh BOM before submission', async () => {
  const { form, runs, enter } = mergeForm({
    getBomPartNumbers: order => order === 'A' ? ['P1', 'P2'] : ['P3'],
    getInHousePartNumbers: parts => parts
  });
  form.onWorkOrderChange(' A ');
  await enter();
  form.productLabel.set('label-A');
  form.onPcbValueChange('S1', 0);
  form.onPcbValueChange('S2', 1);
  await form.execute();
  assert.equal(runs[0].workOrder, 'A');
  form.onWorkOrderChange('B');
  assert.equal(form.result(), null);
  assert.equal(form.productLabel(), '');
  assert.deepEqual(form.pcbSerials(), []);
  form.onWorkOrderChange('A');
  await form.execute();
  assert.equal(runs.length, 1);
  form.onWorkOrderChange('B');
  await enter();
  form.productLabel.set('label-B');
  form.onPcbValueChange('S3', 0);
  form.onPcbValueChange('stale', 1);
  await form.execute();
  assert.deepEqual(runs[1], { workOrder: 'B', productLabel: 'label-B', pcbSerials: ['S3'] });
});

test('late material lookup for the previous order cannot overwrite the new BOM', async () => {
  let finish;
  const oldParts = new Promise(resolve => { finish = resolve; });
  const { form, enter } = mergeForm({
    getBomPartNumbers: order => [order],
    getInHousePartNumbers: parts => parts[0] === 'A' ? oldParts : parts
  });
  form.onWorkOrderChange('A');
  const pending = enter();
  await Promise.resolve();
  form.onWorkOrderChange('B');
  await enter();
  form.onPcbValueChange('S3', 0);
  finish(['P1', 'P2']);
  await pending;
  assert.deepEqual(form.pcbSerials(), ['S3']);
  assert.equal(form.resolving(), false);
  assert.equal(form.resolveError(), null);
});

test('an existing assignment goes directly to PCB verification without unbinding or retrying', async () => {
  const { merge, calls, login } = setup('0480', { trAssignSerialNumberForProductOrWorkOrder: -206 });
  const pending = merge.runMerge({ workOrder: 'WO', productLabel: 'P', pcbSerials: ['PCB'] });
  login(0, 'test');
  const result = await pending;
  assert.equal(result.success, true);
  assert.equal(result.steps[1].returnValue, -206);
  assert.equal(result.steps[1].alreadyAssigned, true);
  assert.equal(result.steps[1].success, true);
  assert.deepEqual(calls.map(call => call.url.split('/').pop()), [
    'regLogin', 'trActivateWorkOrder', 'trAssignSerialNumberForProductOrWorkOrder',
    'trVerifyMerge', 'trMergeParts', 'trUploadState'
  ]);
});

test('only the initial assignment accepts -206, and a failed verification stops the run', async () => {
  const { merge, calls, login } = setup('0480', {
    trAssignSerialNumberForProductOrWorkOrder: -206,
    trVerifyMerge: -206
  });
  const pending = merge.runMerge({ workOrder: 'WO', productLabel: 'P', pcbSerials: ['PCB'] });
  login(0, 'test');
  const result = await pending;
  assert.equal(result.success, false);
  assert.equal(result.failedStep, 3);
  assert.equal(result.steps[2].action, 'trVerifyMerge');
  assert.equal(result.steps[2].success, false);
  assert.ok(calls.every(call => !/trMergeParts|trUploadState|trRemoveSerialNumberFromOrder/.test(call.url)));
});

function serialPage(t, serialApi, path = 'serial') {
  const previousWindow = globalThis.window;
  globalThis.window = { location: { search: '?plant=0480' } };
  const notifications = [];
  const injector = api.Injector.create({ providers: [
    { provide: api.ActivatedRoute, useValue: { snapshot: { routeConfig: { path } } } },
    { provide: api.Router, useValue: { navigate: async () => true } },
    { provide: api.PlantContextService, useValue: {
      unknownPlant: () => false, resolution: () => ({ plant: api.findPlant('0480') })
    } },
    { provide: api.SerialApiService, useValue: serialApi },
    { provide: api.ItacErrorService, useValue: { getErrorText: async () => 'MES error' } },
    { provide: api.ToastService, useValue: {
      success: (_, serial) => notifications.push(serial),
      error: (_, message) => notifications.push(message)
    } }
  ] });
  t.after(() => {
    injector.destroy();
    globalThis.window = previousWindow;
  });
  const page = api.runInInjectionContext(injector, () => new api.SerialCheckComponent());
  return { page, notifications };
}

function serialHistory(serial) {
  const booking = { BOOK_STATE: '1', STATION_NUMBER: '123', WORKSTEP_NUMBER: '7' };
  return {
    returnValue: 0, partNumber: 'Part-' + serial, workOrderNumber: 'WO-' + serial,
    bookingRows: [api.SERIAL_BOOKING_REQUEST_KEYS.map(key => booking[key] ?? '')],
    measureRows: [], failureSlips: []
  };
}

test('editing the input without submitting preserves the queried serial for history and repair', async t => {
  const repairs = [];
  const { page } = serialPage(t, {
    getSerialHistory: async serial => serialHistory(serial),
    getRepairHistory: async (station, serial) => {
      repairs.push({ station, serial });
      return { returnValue: 0, rows: [] };
    }
  });
  page.serialNumber.set(' A ');
  await page.search();
  page.serialNumber.set('B');
  assert.equal(page.result().serialNumber, 'A');
  assert.equal(page.result().partNumber, 'Part-A');
  assert.equal(page.result().workOrderNumber, 'WO-A');
  await page.openRepair(page.bookingDisplayRows()[0]);
  assert.deepEqual(repairs, [{ station: '123', serial: 'A' }]);
  assert.equal(page.repairContext().serialNumber, 'A');
  await page.search();
  assert.equal(page.result().serialNumber, 'B');
  assert.equal(page.repairOpen(), false);
});

test('late history responses and errors cannot replace a newer scan or its loading state', async t => {
  const pending = [];
  const { page, notifications } = serialPage(t, {
    getSerialHistory: () => new Promise((resolve, reject) => pending.push({ resolve, reject }))
  });
  page.serialNumber.set('A');
  const first = page.search();
  page.serialNumber.set('B');
  const second = page.search();
  page.serialNumber.set('C');
  const third = page.search();
  pending[1].reject(new Error('Late error'));
  await second;
  assert.equal(page.loading(), true);
  assert.equal(page.error(), null);
  pending[2].resolve(serialHistory('C'));
  await third;
  pending[0].resolve(serialHistory('A'));
  await first;
  assert.equal(page.result().serialNumber, 'C');
  assert.equal(page.result().workOrderNumber, 'WO-C');
  assert.equal(page.loading(), false);
  assert.deepEqual(notifications, ['C']);
});

async function kpiCard(t, values, plant = {
  id: '0480',
  timeZone: 'Asia/Shanghai',
  stationGroups: [{ key: 'aoi', stations: [{ number: '123', label: 'Line 1' }] }]
}) {
  const requests = [];
  const http = {
    plantSession: async () => ({ sessionContext: {} }),
    post: async (_, action, body) => ({
      result: {
        return_value: 0,
        performanceIndicatorResultValues: action === 'mdcGetKeyPerformanceIndicators' ? values : [],
        stationMultiSettingsResultValues: ['PN-' + body.stationNumber, 'Control board', '4711', '1'],
        conditionResultValues: ['Production']
      }
    })
  };
  const injector = api.Injector.create({ providers: [
    { provide: api.PlantContextService, useValue: {
      plant: () => plant, unknownPlant: () => false, notConfigured: () => false
    } },
    { provide: api.ItacHttpService, useValue: http },
    { provide: api.ToastService, useValue: { success() {}, error() {} } },
    { provide: api.SupportService, useValue: {
      requestSupport: body => {
        requests.push(body);
        return of({ requestId: 'test' });
      }
    } },
    api.KpiApiService
  ] });
  t.after(() => injector.destroy());
  const page = api.runInInjectionContext(injector, () => new api.KpiDashboardComponent());
  await page.refreshAll();
  return { page, card: page.cardViews()[0], requests };
}

test('missing or malformed KPIs stay neutral while available metrics remain visible', async t => {
  const { card } = await kpiCard(t, [null, '', 'bad', '  ', '98.75', null, '0', '1250']);
  assert.equal(card.headerState, 'idle');
  assert.deepEqual(card.rates.map(cell => cell.display + cell.unit), ['—', '98.75%']);
  assert.deepEqual(card.counts.map(cell => [cell.label, cell.display]), [
    ['First pass', '0'], ['Pass', '—'], ['Total', '1,250']
  ]);
  assert.equal(card.statusLabel, 'No data');
  const { card: short } = await kpiCard(t, [0, 0, 0, '45', '50', 1, 0]);
  assert.equal(short.headerState, 'idle');
  assert.equal(short.counts[2].display, '—');
});

test('a real zero FPY with production stays red and support receives unrounded values', async t => {
  const { page, card, requests } = await kpiCard(t, [0, 0, 0, '0.0', '87.3456', '1190', 0, 1400]);
  assert.equal(card.headerState, 'danger');
  assert.deepEqual(card.rates.map(cell => cell.display + cell.unit), ['0.00%', '87.35%']);
  page.requestSupport(card);
  page.confirmSupport();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].product, 'PN-123 Control board (WO 4711)');
  const { fpy, yieldRate, passCount, firstPassCount, totalCount } = requests[0];
  assert.deepEqual([fpy, yieldRate, passCount, firstPassCount, totalCount], [0, 87.3456, 1190, 0, 1400]);
});

test('an incomplete KPI snapshot cannot send a support request with fabricated zeroes', async t => {
  const { page, card, requests } = await kpiCard(t, [0, 0, 0, '42.5', 'invalid', 5, 4, 10]);
  assert.equal(card.headerState, 'danger');
  assert.equal(card.supportMetrics, null);
  page.requestSupport(card);
  page.confirmSupport();
  assert.equal(requests.length, 0);
});

test('the plant determines the last shift, independent of the browser time zone', t => {
  const previous = process.env.TZ;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  const now = Date.parse('2026-01-14T08:00:00Z');
  const cases = [
    ['0480', '2026-01-13T22:00:00Z', '2026-01-14T06:00:00Z', '2026-01-14 06:00 – 14:00'],
    ['0530', '2026-01-13T20:00:00Z', '2026-01-14T04:00:00Z', '2026-01-13 22:00 – 2026-01-14 06:00'],
    ['0002', '2026-01-13T21:00:00Z', '2026-01-14T05:00:00Z', '2026-01-13 22:00 – 2026-01-14 06:00']
  ];
  for (const browserZone of ['Asia/Shanghai', 'Europe/Sofia', 'America/New_York']) {
    process.env.TZ = browserZone;
    for (const [plant, from, to, label] of cases) {
      const zone = api.findPlant(plant).timeZone;
      assert.deepEqual(api.resolveKpiWindow('lastShift', zone, now), {
        from: Date.parse(from), to: Date.parse(to), label
      });
    }
  }
});

test('Saturday 06:00 closes both the night shift and production week in Sofia', () => {
  const zone = api.findPlant('0530').timeZone;
  const cutoff = Date.parse('2026-07-11T03:00:00Z');
  const shift = ms => api.resolveKpiWindow('lastShift', zone, ms);
  const week = ms => api.resolveKpiWindow('lastWeek', zone, ms);
  assert.equal(shift(cutoff - 1).label, '2026-07-10 14:00 – 22:00');
  assert.equal(week(cutoff - 1).label, '2026-06-29 00:00 – 2026-07-04 06:00');
  assert.equal(shift(cutoff).label, '2026-07-10 22:00 – 2026-07-11 06:00');
  assert.equal(week(cutoff).label, '2026-07-06 00:00 – 2026-07-11 06:00');
  assert.equal(week(cutoff).from, Date.parse('2026-07-05T21:00:00Z'));
  assert.equal(week(cutoff).to, cutoff);
  assert.deepEqual(shift(Date.parse('2026-07-13T08:00:00Z')), shift(cutoff));
});

test('European daylight saving changes preserve local shift boundaries and rolling durations', () => {
  for (const [id, winterEnd, summerEnd] of [
    ['0530', '04:00:00', '03:00:00'], ['0002', '05:00:00', '04:00:00']
  ]) {
    const zone = api.findPlant(id).timeZone;
    for (const [now, day, end] of [
      ['2026-03-30T07:00:00Z', '2026-03-28', winterEnd],
      ['2026-10-26T07:00:00Z', '2026-10-24', summerEnd]
    ]) {
      const shift = api.resolveKpiWindow('lastShift', zone, Date.parse(now));
      assert.equal(shift.to, Date.parse(day + 'T' + end + 'Z'));
      assert.equal(shift.to - shift.from, 8 * 3600000);
    }
    for (const now of ['2026-03-29T01:30:00Z', '2026-10-25T01:30:00Z']) {
      for (const [mode, hours] of [['lastHour', 1], ['last8h', 8]]) {
        const window = api.resolveKpiWindow(mode, zone, Date.parse(now));
        assert.equal(window.to, Date.parse(now));
        assert.equal(window.to - window.from, hours * 3600000);
      }
    }
  }
});

test('repeated local times at the end of daylight saving have distinct offsets', () => {
  const window = api.resolveKpiWindow('lastHour', 'Europe/Sofia', Date.parse('2026-10-25T01:30:00Z'));
  assert.equal(window.label, '2026-10-25 03:30 (UTC+3:00) – 2026-10-25 03:30 (UTC+2:00)');
});

test('Panel Info scans preserve both the submitted member and its panel reference', async t => {
  const calls = [];
  const { page } = serialPage(t, {
    getPanelMembers: async serial => {
      calls.push(serial);
      return { returnValue: -203, members: [
        { serialNumber: 'PANEL-1', serialNumberPos: 1 },
        { serialNumber: 'MEMBER-2', serialNumberPos: 2 }
      ] };
    },
    getPanelPcbHistory: async serial => ({ ...serialHistory(serial), bookingRows: [] })
  }, 'serial/panel');
  page.serialNumber.set(' MEMBER-2 ');
  page.onScanEnter();
  await new Promise(resolve => setImmediate(resolve));
  page.serialNumber.set('NEW');
  assert.deepEqual(calls, ['MEMBER-2']);
  assert.equal(page.panelResult().serialNumber, 'MEMBER-2');
  assert.equal(page.panelResult().panelRef, 'PANEL-1');
  assert.equal(page.result(), null);
});

test('all plant groups retain station order, product identifiers and optional machine state', async t => {
  for (const id of ['0480', '0530', '0002']) {
    const plant = api.findPlant(id);
    for (const group of plant.stationGroups) {
      const { page } = await kpiCard(t, [0, 0, 0, 95, 98, 98, 95, 100], {
        ...plant, stationGroups: [group]
      });
      const cards = page.cardViews();
      assert.deepEqual(cards.map(card => card.station), group.stations);
      for (const card of cards) {
        assert.equal(card.product.partNumber, 'PN-' + card.station.number);
        assert.equal(card.product.workOrderNumber, '4711');
        assert.equal(card.conditionDisplay, card.station.conditionStationNumber ? 'Production' : '');
        assert.equal(card.statusLabel, 'On target');
      }
    }
  }
});

test('no production and zero FPY with production have distinct status labels', async t => {
  const idle = await kpiCard(t, [0, 0, 0, 0, 0, 0, 0, 0]);
  const low = await kpiCard(t, [0, 0, 0, 0, 0, 0, 0, 20]);
  assert.equal(idle.card.statusLabel, 'No production');
  assert.equal(low.card.statusLabel, 'Low FPY');
  assert.equal(low.card.headerState, 'danger');
});

test('measurement filters combine by column and can be cleared after zero matches', async t => {
  const rows = [
    ['AOI 1', 'i_sch5V', '1'],
    ['AOI 1', 'i_sc12V', '0'],
    ['AOI 2', 'i_sch5V', '1'],
    ['AOI 1', 'u_cbusH_0', '1']
  ].map(([station, name, state]) => {
    const values = { STATION_DESC: station, MEASURE_NAME: name, MEASURE_FAIL_CODE: state };
    return api.SERIAL_MEASURE_KEYS.map(key => values[key] ?? '');
  });
  const { page } = serialPage(t, {
    getSerialHistory: async serial => ({ ...serialHistory(serial), measureRows: rows })
  });
  page.serialNumber.set('A');
  await page.search();
  assert.equal(page.hasMeasureFilters(), false);
  page.stationFilter.set('AOI 1');
  page.measureFilter.set(' I_SC ');
  page.onStateFilterChange('failed');
  assert.deepEqual(page.filteredMeasureRows(), [rows[0]]);
  assert.ok(Object.values(page.activeFilters()).every(Boolean));
  page.measureFilter.set('missing');
  assert.equal(page.measureDisplayRows().length, 0);
  assert.deepEqual(page.availableStations(), ['AOI 1', 'AOI 2']);
  page.clearMeasureFilters();
  assert.equal(page.hasMeasureFilters(), false);
  assert.deepEqual(page.filteredMeasureRows(), rows);
});

test('measurement filters follow the submitted serial, ignoring surrounding whitespace', async t => {
  const { page } = serialPage(t, {
    getSerialHistory: async serial => ({
      ...serialHistory(serial),
      measureRows: [['1', '7', serial === 'A' ? 'AOI 1' : 'AOI 2', 'i_sc5', '24', '24', '25', '1']]
    })
  });
  page.serialNumber.set('A');
  await page.search();
  page.stationFilter.set('AOI 1');
  page.measureFilter.set('i_sc');
  page.onStateFilterChange('failed');

  page.serialNumber.set('B');
  assert.equal(page.hasMeasureFilters(), true);
  page.serialNumber.set('   ');
  await page.search();
  assert.equal(page.hasMeasureFilters(), true);

  page.serialNumber.set(' A ');
  await page.search();
  assert.ok(Object.values(page.activeFilters()).every(Boolean));
  assert.equal(page.filteredMeasureRows().length, 1);

  page.serialNumber.set('B');
  const lookup = page.search();
  assert.equal(page.hasMeasureFilters(), false);
  await lookup;
  assert.equal(page.filteredMeasureRows().length, 1);
  assert.equal(page.filteredMeasureRows()[0][2], 'AOI 2');
});
