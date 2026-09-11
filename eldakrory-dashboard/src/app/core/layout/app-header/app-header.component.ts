import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './app-header.component.html',
})
export class AppHeaderComponent {
  @Input() isRtl = false;

  @Output() openMenu = new EventEmitter<void>();
  @Output() toggleLanguage = new EventEmitter<void>();
  @Output() signOut = new EventEmitter<void>();

  onSignOutClick(e?: Event) {
    e?.preventDefault();
    e?.stopPropagation();
    this.signOut.emit();
  }
}
