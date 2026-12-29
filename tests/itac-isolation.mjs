import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';

await mkdir('.angular', { recursive: true });
await build({
  stdin: {
    contents: `
      import '@angular/compiler';
      export { Injector, signal } from '@angular/core';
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

function setup(id = '0480') {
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
      return of({ result: { return_value: 0 } });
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
