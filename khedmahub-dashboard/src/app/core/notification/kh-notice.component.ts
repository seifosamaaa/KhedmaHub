import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

import { NoticeKind } from './notice-state';

/**
 * One presentational notice for every dashboard management page.
 *
 * Callers own the message/timer lifecycle through NoticeState; this component
 * only renders the shared accessible anatomy and emits manual dismissal.
 */
@Component({
  selector: 'app-kh-notice',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  template: `
    <div
      *ngIf="message"
      class="kh-alert kh-notice"
      [class.kh-alert-success]="kind === 'success'"
      [class.kh-alert-danger]="kind === 'error'"
      [attr.role]="kind === 'error' ? 'alert' : 'status'"
      [attr.aria-live]="kind === 'error' ? 'assertive' : 'polite'"
    >
      <span class="kh-alert-icon" aria-hidden="true">
        <i
          [ngClass]="
            kind === 'success' ? 'ri-checkbox-circle-line' : 'ri-error-warning-line'
          "
        ></i>
      </span>

      <span class="kh-alert-copy">{{ message }}</span>

      <button
        type="button"
        class="kh-notice-close"
        (click)="dismissed.emit()"
        [attr.aria-label]="'common.close' | translate"
        [attr.title]="'common.close' | translate"
      >
        <i class="ri-close-line" aria-hidden="true"></i>
      </button>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .kh-notice {
        gap: 0.8rem;
        min-height: 2.85rem;
        animation: kh-notice-in 180ms var(--kh-ease) both;
        transition:
          opacity var(--kh-speed) var(--kh-ease),
          transform var(--kh-speed) var(--kh-ease);
      }

      .kh-notice.kh-alert-success {
        align-items: center;
        border-color: var(--kh-success-line);
        background: var(--kh-success-soft);
        color: #31533b;
        font-size: 0.82rem;
        font-weight: 600;
      }

      .kh-notice .kh-alert-icon {
        display: grid;
        place-items: center;
        flex: 0 0 auto;
        width: 1.9rem;
        height: 1.9rem;
        border-radius: var(--kh-radius-md);
        font-size: 1.15rem;
      }

      .kh-notice.kh-alert-success .kh-alert-icon {
        background: #dcebd6;
      }

      /* The check-circle itself is green — never the global red alert icon. */
      .kh-notice.kh-alert-success .kh-alert-icon i {
        color: var(--kh-success);
      }

      .kh-notice.kh-alert-danger .kh-alert-icon {
        background: #f9e2dd;
      }

      .kh-notice.kh-alert-danger .kh-alert-icon i {
        color: var(--kh-danger-strong);
      }

      .kh-notice .kh-alert-copy {
        flex: 1;
        min-width: 0;
      }

      .kh-notice-close {
        display: grid;
        place-items: center;
        flex: 0 0 auto;
        width: 1.7rem;
        height: 1.7rem;
        padding: 0;
        border: 0;
        border-radius: var(--kh-radius-sm);
        background: transparent;
        color: inherit;
        font-size: 1rem;
        cursor: pointer;
      }

      .kh-notice-close:hover,
      .kh-notice-close:focus-visible {
        background: rgba(0, 0, 0, 0.06);
        outline: var(--kh-focus-ring);
        outline-offset: 1px;
      }

      @keyframes kh-notice-in {
        from {
          opacity: 0;
          transform: translateY(-0.35rem) scale(0.99);
        }
        to {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .kh-notice {
          animation: none;
          transition: none;
        }
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KhNoticeComponent {
  @Input() message: string | null = null;
  @Input() kind: NoticeKind = 'success';
  @Output() readonly dismissed = new EventEmitter<void>();
}
