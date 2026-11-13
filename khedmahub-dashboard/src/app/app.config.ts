import { APP_INITIALIZER, ApplicationConfig, importProvidersFrom, inject } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';

import { routes } from './app.routes';

import {
  MissingTranslationHandler,
  MissingTranslationHandlerParams,
  TranslateLoader,
  TranslateModule,
  TranslateService,
} from '@ngx-translate/core';

import { Observable, of, firstValueFrom } from 'rxjs';

// ✅ IMPORTANT: Interceptor
import { authInterceptor } from './core/auth/auth.interceptor';

// ✅ Language store (also owns the legacy Eldakrory-key migration)
import { I18nService } from './core/i18n/i18n.service';

// ✅ JSON from core/i18n
import ar from './core/i18n/ar.json';
import en from './core/i18n/en.json';

class InMemoryTranslateLoader implements TranslateLoader {
  private readonly map: Record<string, any> = { ar, en };

  getTranslation(lang: string): Observable<any> {
    return of(this.map[lang] ?? this.map['ar'] ?? {});
  }
}

export function translateLoaderFactory() {
  return new InMemoryTranslateLoader();
}

class ReturnKeyMissingHandler implements MissingTranslationHandler {
  handle(params: MissingTranslationHandlerParams) {
    return params.key;
  }
}

export function i18nInitializerFactory() {
  const translate = inject(TranslateService);
  const doc = inject(DOCUMENT);
  const i18n = inject(I18nService);

  return async () => {
    const lang = i18n.lang();
    const dir: 'rtl' | 'ltr' = lang === 'ar' ? 'rtl' : 'ltr';

    doc.documentElement.lang = lang;
    doc.documentElement.dir = dir;
    doc.body.dir = dir;

    translate.addLangs(['ar', 'en']);
    translate.setDefaultLang('ar');

    await firstValueFrom(translate.use(lang));
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(withInterceptors([authInterceptor])),
    provideRouter(routes),

    importProvidersFrom(
      TranslateModule.forRoot({
        fallbackLang: 'ar',
        loader: {
          provide: TranslateLoader,
          useFactory: translateLoaderFactory,
          deps: [],
        },
        missingTranslationHandler: {
          provide: MissingTranslationHandler,
          useClass: ReturnKeyMissingHandler,
        },
      })
    ),

    {
      provide: APP_INITIALIZER,
      multi: true,
      useFactory: i18nInitializerFactory,
      deps: [],
    },
  ],
};
