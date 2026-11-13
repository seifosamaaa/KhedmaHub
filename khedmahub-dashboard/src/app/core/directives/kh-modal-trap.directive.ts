// src/app/core/directives/kh-modal-trap.directive.ts
// Shared dashboard modal behavior extracted from the Clients page:
//  - Escape closes the modal            -> emits khModalTrapClosed
//  - Tab is trapped inside the panel    -> no focus escapes behind the overlay
//  - Focus moves to the panel on open   -> and is restored to the opener on close
//  - Body scroll is locked while open   -> adds the global `.overflow-hidden` utility
//
// Usage (modal panel element):
//   <div class="kh-modal-panel"
//        tabindex="-1"
//        [khModalTrapActive]="mode() !== 'none'"
//        (khModalTrapClosed)="closeModal()">
import {
  Directive,
  ElementRef,
  OnDestroy,
  effect,
  inject,
  input,
  output,
} from '@angular/core';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

@Directive({
  selector: '[khModalTrapActive]',
  standalone: true,
  host: {
    '(keydown)': 'onKeydown($event)',
  },
})
export class KhModalTrapDirective implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Whether the modal currently displays (bind the modal-mode signal). */
  readonly khModalTrapActive = input(false);

  /** Emitted when the user presses Escape inside the panel. */
  readonly khModalTrapClosed = output<void>();

  private lastFocused: HTMLElement | null = null;
  private bodyLocked = false;

  constructor() {
    effect(() => this.toggleActive(this.khModalTrapActive()));
  }

  private toggleActive(active: boolean): void {
    if (active && !this.bodyLocked) {
      this.lastFocused =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      document.body.classList.add('overflow-hidden');
      this.bodyLocked = true;

      const panel = this.host.nativeElement;
      if (!panel.hasAttribute('tabindex')) {
        panel.setAttribute('tabindex', '-1');
      }
      panel.focus({ preventScroll: true });
      return;
    }

    if (!active && this.bodyLocked) {
      document.body.classList.remove('overflow-hidden');
      this.bodyLocked = false;
      this.lastFocused?.focus({ preventScroll: true });
      this.lastFocused = null;
    }
  }

  /** Escape closes; Tab cycles within the panel. */
  onKeydown(event: KeyboardEvent): void {
    if (!this.bodyLocked) return;

    if (event.key === 'Escape') {
      event.stopPropagation();
      this.khModalTrapClosed.emit();
      return;
    }

    if (event.key === 'Tab') {
      this.trapFocus(event);
    }
  }

  private trapFocus(event: KeyboardEvent): void {
    const panel = this.host.nativeElement;
    const focusables = Array.from(
      panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    ).filter((el) => el.offsetParent !== null || el === document.activeElement);

    if (focusables.length === 0) return;

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const current = document.activeElement as HTMLElement | null;

    if (event.shiftKey) {
      if (!current || current === panel || current === first) {
        event.preventDefault();
        last.focus();
      }
      return;
    }

    if (!current || current === last) {
      event.preventDefault();
      first.focus();
    }
  }

  ngOnDestroy(): void {
    if (this.bodyLocked) {
      document.body.classList.remove('overflow-hidden');
      this.bodyLocked = false;
      this.lastFocused?.focus({ preventScroll: true });
      this.lastFocused = null;
    }
  }
}
