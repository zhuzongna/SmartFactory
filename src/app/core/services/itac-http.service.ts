import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { PlantResolution } from '../models/plant.model';
import { PlantContextService } from './plant-context.service';
import {
  RegLoginRequestBody,
  RegLoginResponse,
} from '../models/itac.models';

const SESSION_KEY_PREFIX = 'itac-session-id';
const TEST_BASE_URL = '/mes-test/imsapi/rest/actions';
const TEST_SESSION_KEY = `${SESSION_KEY_PREFIX}:manual-booking-test`;
const TEST_LOGIN_STATION = '048001100001';

interface SessionContext {
  sessionId: string;
  persId: string;
  locale: string;
}

interface PlantSession {
  target: PlantResolution;
  sessionContext: SessionContext;
}

@Injectable({ providedIn: 'root' })
export class ItacHttpService {
  private readonly http = inject(HttpClient);
  private readonly plants = inject(PlantContextService);
  private readonly pending = new Map<string, Promise<SessionContext>>();

  requirePlant(): PlantResolution {
    const target = this.plants.resolution();
    if (target.unknown) throw new Error('Unknown plant. Select a valid plant before continuing.');
    return target;
  }

  async plantSession(target = this.requirePlant()): Promise<PlantSession> {
    this.assertCurrent(target);
    const plant = target.plant;
    const sessionContext = await this.session(
      SESSION_KEY_PREFIX + ':' + plant.id, plant.itacBaseUrl, plant.loginStationNumber, plant.locale
    );
    return { target, sessionContext };
  }

  testSession(): Promise<SessionContext> {
    return this.session(TEST_SESSION_KEY, TEST_BASE_URL, TEST_LOGIN_STATION, 'en_EN');
  }

  refreshTestSession(): Promise<SessionContext> {
    localStorage.removeItem(TEST_SESSION_KEY);
    return this.testSession();
  }

  post<T>(session: PlantSession, action: string, body: object): Promise<T> {
    this.assertCurrent(session.target);
    return this.send<T>(session.target.plant.itacBaseUrl, action, body);
  }

  postTest<T>(action: string, body: object): Promise<T> {
    return this.send<T>(TEST_BASE_URL, action, body);
  }

  private assertCurrent(target: PlantResolution): void {
    if (this.requirePlant() !== target) throw new Error('Plant changed. Start the operation again.');
  }

  private send<T>(base: string, action: string, body: object): Promise<T> {
    return firstValueFrom(this.http.post<T>(base + '/' + action, body));
  }

  private async session(key: string, base: string, stationNumber: string, locale: string): Promise<SessionContext> {
    const active = this.pending.get(key);
    if (active) return active;

    const cached = localStorage.getItem(key);
    if (cached && key !== TEST_SESSION_KEY) return { sessionId: cached, persId: '0', locale };
    if (cached) {
      try {
        const context = JSON.parse(cached);
        if (context?.sessionId && typeof context.sessionId === 'string' &&
            typeof context.persId === 'string' && typeof context.locale === 'string') return context;
      } catch {
        // Replace a corrupt test session with a fresh login.
      }
      localStorage.removeItem(key);
    }

    const login = this.login(key, base, stationNumber, locale).finally(() => this.pending.delete(key));
    this.pending.set(key, login);
    return login;
  }

  private async login(key: string, base: string, stationNumber: string, locale: string): Promise<SessionContext> {
    const test = key === TEST_SESSION_KEY;
    const body: RegLoginRequestBody = {
      sessionValidationStruct: {
        stationNumber,
        stationPassword: '',
        user: '',
        password: '',
        client: '01',
        registrationType: 'S',
        systemIdentifier: 'RESTcallTest(extern)'
      }
    };
    const response = await this.send<RegLoginResponse>(base, 'regLogin', body);
    const issued = response?.result?.sessionContext;
    if (!issued?.sessionId) throw new Error('Login failed: iTAC did not return a sessionId.');
    const context = {
      sessionId: String(issued.sessionId),
      persId: test ? String(issued.persId ?? '0') : '0',
      locale: test ? String(issued.locale ?? locale) : locale
    };
    localStorage.setItem(key, test ? JSON.stringify(context) : context.sessionId);
    return context;
  }
}
