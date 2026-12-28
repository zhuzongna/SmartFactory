import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export type SupportPriority = 'Normal' | 'High' | 'Low';

export interface SupportRequest {
    line: string;
    station: string;
    fpy: number;
    /** Plant-specific mailboxes, maintained in the dashboard component. */
    recipients: string[];
    priority: SupportPriority;
    note?: string;
    requestedBy: string;
    /** KPI snapshot shown in the mail table (captured when the button is pressed). */
    yieldRate: number;
    passCount: number;
    firstPassCount: number;
    totalCount: number;
    /** viewMode key, e.g. lastHour / last8h / lastShift / lastWeek. */
    kpiPeriod: string;
    /** Card condition line (CONDITION_DESC) and product/work-order text. */
    condition: string;
    product: string;
}

@Injectable({ providedIn: 'root' })
export class SupportService {
    private readonly http = inject(HttpClient);

    requestSupport(body: SupportRequest): Observable<{ requestId: string; status: string }> {
        return this.http.post<{ requestId: string; status: string }>(
            '/api/Support/request', body);
    }
}
