// i18n.service.ts

import { Injectable, computed, signal } from '@angular/core';

import ar from './ar.json';
import en from './en.json';

export type Lang = 'ar' | 'en';
const STORAGE_KEY = 'eldakrory.lang';

type Dict = Record<string, any>;

@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly _lang = signal<Lang>(this.load());

  readonly lang = computed(() => this._lang());
  readonly dir = computed(() => (this._lang() === 'ar' ? 'rtl' : 'ltr'));
  readonly isRtl = computed(() => this.dir() === 'rtl');

  private readonly dict = computed<Dict>(() => (this._lang() === 'ar' ? (ar as Dict) : (en as Dict)));

  constructor() {
    // تأكد إن أول ما السيرفس يشتغل يطبّق اللغة على الـ document
    this.applyToDocument(this._lang());
  }

  set(lang: Lang) {
    this._lang.set(lang);
    this.persist(lang);
    this.applyToDocument(lang);
  }

  toggle() {
    this.set(this._lang() === 'ar' ? 'en' : 'ar');
  }

  /** ترجمة بالمفتاح فقط: 'nav.dashboard' */
  t(key: string): string {
    const val = this.getByPath(this.dict(), key);
    return typeof val === 'string' && val.trim() ? val : key;
  }

  private getByPath(obj: any, path: string): any {
    if (!obj || !path) return undefined;
    const parts = String(path).split('.');
    let cur: any = obj;
    for (const p of parts) {
      if (cur && Object.prototype.hasOwnProperty.call(cur, p)) cur = cur[p];
      else return undefined;
    }
    return cur;
  }

  private load(): Lang {
    try {
      const raw = String(localStorage.getItem(STORAGE_KEY) || '').toLowerCase();
      return raw === 'en' ? 'en' : 'ar';
    } catch {
      return 'ar';
    }
  }

  private persist(lang: Lang) {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  }

  private applyToDocument(lang: Lang) {
    try {
      const dir = lang === 'ar' ? 'rtl' : 'ltr';
      document.documentElement.lang = lang;
      document.documentElement.dir = dir;

      document.body.dir = dir;

      window.dispatchEvent(new CustomEvent('eldakrory:langChanged'));
    } catch {

    }
  }
}
