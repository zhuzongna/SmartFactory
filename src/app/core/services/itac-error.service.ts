import { Injectable, inject } from '@angular/core';
import { ItacHttpService } from './itac-http.service';

@Injectable({ providedIn: 'root' })
export class ItacErrorService {
  private readonly http = inject(ItacHttpService);

  /** Resolves an iTAC error code into human-readable text. */
  async getErrorText(errorCode: number, target = this.http.requirePlant()): Promise<string> {
    const session = await this.http.plantSession(target);
    const body = {
      sessionContext: session.sessionContext,
      errorCode
    };
    const response = await this.http.post<{ result?: { errorString?: string } }>(session, 'imsapiGetErrorText', body);
    return response?.result?.errorString ?? `Unknown error (${errorCode})`;
  }

  /** Same lookup as getErrorText, but on the TEST endpoint — Manual Booking
   *  must not send even this read-only call to a live plant iTAC. */
  async getErrorTextTest(errorCode: number): Promise<string> {
    const sessionContext = await this.http.testSession();
    const body = {
      sessionContext,
      errorCode
    };
    const response = await this.http.postTest<{ result?: { errorString?: string } }>('imsapiGetErrorText', body);
    return response?.result?.errorString ?? `Unknown error (${errorCode})`;
  }
}
