import { Injectable, signal } from '@angular/core';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: number;
  type: ToastType;
  title: string;
  detail?: string;
}

/**
 * Lightweight toast service.
 *
 * Success / info / warning toasts auto-dismiss after 4 seconds.
 * Error toasts stay until the user closes them.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private nextId = 1;
  readonly toasts = signal<ToastItem[]>([]);

  show(type: ToastType, title: string, detail?: string, duration = 4000): void {
    const id = this.nextId++;
    this.toasts.update((list) => [...list, { id, type, title, detail }]);

    if (duration > 0) {
      window.setTimeout(() => this.dismiss(id), duration);
    }
  }

  success(title: string, detail?: string): void {
    this.show('success', title, detail);
  }

  info(title: string, detail?: string): void {
    this.show('info', title, detail);
  }

  warning(title: string, detail?: string): void {
    this.show('warning', title, detail);
  }

  error(title: string, detail?: string): void {
    this.show('error', title, detail, 0);
  }

  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((toast) => toast.id !== id));
  }
}
