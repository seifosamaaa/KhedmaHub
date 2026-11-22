import { DestroyRef, Injectable, inject, signal } from '@angular/core';

export type NoticeKind = 'success' | 'error';

/** Single source of truth for dashboard notification lifetime. */
export const NOTICE_DURATION_MS = 4000;

/**
 * Timer-backed notification state for one page/component instance.
 *
 * Provide it on the component so Angular's DestroyRef clears a pending timer
 * together with the page. Success notices auto-dismiss after exactly 4000ms;
 * error notices stay visible until replaced or dismissed so validation and
 * API failures are not hidden from the user.
 */
@Injectable()
export class NoticeState {
  readonly message = signal<string | null>(null);
  readonly kind = signal<NoticeKind>('success');

  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearTimer());
  }

  /** Replace the current notice and (for success) start a fresh 4000ms timer. */
  show(message: string, kind: NoticeKind = 'success'): void {
    this.clearTimer();
    this.kind.set(kind);
    this.message.set(message);

    if (kind === 'success') {
      this.timer = setTimeout(() => this.dismiss(), NOTICE_DURATION_MS);
    }
  }

  success(message: string): void {
    this.show(message, 'success');
  }

  error(message: string): void {
    this.show(message, 'error');
  }

  dismiss(): void {
    this.clearTimer();
    this.message.set(null);
  }

  /** Exposed for deterministic timer lifecycle tests. */
  get hasActiveTimer(): boolean {
    return this.timer !== null;
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }
}
