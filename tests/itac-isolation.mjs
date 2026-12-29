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
      export { SERIAL_BOOKING_REQUEST_KEYS } from './src/app/core/models/itac.models';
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

function serialPage(t, serialApi) {
  const previousWindow = globalThis.window;
  globalThis.window = { location: { search: '?plant=0480' } };
  const notifications = [];
  const injector = api.Injector.create({ providers: [
    { provide: api.ActivatedRoute, useValue: { snapshot: { routeConfig: { path: 'serial' } } } },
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
