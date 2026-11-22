import { Component, inject } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KhNoticeComponent } from './kh-notice.component';
import { NOTICE_DURATION_MS, NoticeState } from './notice-state';

@Component({
  standalone: true,
  imports: [KhNoticeComponent],
  providers: [NoticeState],
  template: `
    <app-kh-notice
      [message]="notice.message()"
      [kind]="notice.kind()"
      (dismissed)="notice.dismiss()"
    ></app-kh-notice>
  `,
})
class NoticeHostComponent {
  readonly notice = inject(NoticeState);
}

describe('shared dashboard notifications', () => {
  let fixture: ComponentFixture<NoticeHostComponent>;
  let host: NoticeHostComponent;

  const noticeEl = (): HTMLElement | null =>
    fixture.nativeElement.querySelector('.kh-notice');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NoticeHostComponent, TranslateModule.forRoot()],
    }).compileComponents();

    fixture = TestBed.createComponent(NoticeHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders success with green check-circle anatomy and accessible live status', () => {
    host.notice.success('Saved successfully.');
    fixture.detectChanges();

    const notice = noticeEl()!;
    expect(notice.classList.contains('kh-alert-success')).toBe(true);
    expect(notice.classList.contains('kh-alert-danger')).toBe(false);
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.getAttribute('aria-live')).toBe('polite');
    expect(notice.querySelector('.ri-checkbox-circle-line')).toBeTruthy();
    expect(notice.querySelector('.ri-error-warning-line')).toBeNull();
    expect(notice.querySelector('.kh-notice-close')).toBeTruthy();
    expect(notice.textContent).toContain('Saved successfully.');
  });

  it(`auto-dismisses success at exactly ${NOTICE_DURATION_MS}ms`, () => {
    vi.useFakeTimers();
    host.notice.success('Saved successfully.');
    fixture.detectChanges();

    vi.advanceTimersByTime(NOTICE_DURATION_MS - 1);
    fixture.detectChanges();
    expect(host.notice.message()).toBe('Saved successfully.');
    expect(noticeEl()).toBeTruthy();

    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(host.notice.message()).toBeNull();
    expect(noticeEl()).toBeNull();
    expect(host.notice.hasActiveTimer).toBe(false);
  });

  it('clears the previous timer and starts a fresh one when replaced', () => {
    vi.useFakeTimers();
    host.notice.success('First notice');
    vi.advanceTimersByTime(3000);

    host.notice.success('Second notice');
    fixture.detectChanges();
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(host.notice.message()).toBe('Second notice');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(host.notice.message()).toBeNull();
  });

  it('never leaves more than one active timer for repeated success notices', () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

    for (let i = 0; i < 5; i += 1) {
      host.notice.success(`Notice ${i}`);
      expect(host.notice.hasActiveTimer).toBe(true);
    }

    // One clear per replacement (the first notice had no prior timer).
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(4);
    clearTimeoutSpy.mockRestore();
  });

  it('manually closes the notice and cancels its timer', () => {
    vi.useFakeTimers();
    host.notice.success('Saved successfully.');
    fixture.detectChanges();

    noticeEl()!.querySelector<HTMLButtonElement>('.kh-notice-close')!.click();
    fixture.detectChanges();

    expect(host.notice.message()).toBeNull();
    expect(noticeEl()).toBeNull();
    expect(host.notice.hasActiveTimer).toBe(false);

    vi.advanceTimersByTime(NOTICE_DURATION_MS);
    fixture.detectChanges();
    expect(noticeEl()).toBeNull();
  });

  it('keeps error notices red, assertive and visible until dismissed', () => {
    vi.useFakeTimers();
    host.notice.error('Request failed.');
    fixture.detectChanges();

    const notice = noticeEl()!;
    expect(notice.classList.contains('kh-alert-danger')).toBe(true);
    expect(notice.classList.contains('kh-alert-success')).toBe(false);
    expect(notice.getAttribute('role')).toBe('alert');
    expect(notice.getAttribute('aria-live')).toBe('assertive');
    expect(notice.querySelector('.ri-error-warning-line')).toBeTruthy();
    expect(notice.querySelector('.ri-checkbox-circle-line')).toBeNull();

    vi.advanceTimersByTime(NOTICE_DURATION_MS);
    fixture.detectChanges();
    expect(host.notice.message()).toBe('Request failed.');
    expect(noticeEl()).toBeTruthy();
    expect(host.notice.hasActiveTimer).toBe(false);
  });

  it('clears a pending timer when its owning component is destroyed', () => {
    vi.useFakeTimers();
    host.notice.success('Saved successfully.');
    expect(host.notice.hasActiveTimer).toBe(true);

    fixture.destroy();

    expect(host.notice.hasActiveTimer).toBe(false);
  });
});
