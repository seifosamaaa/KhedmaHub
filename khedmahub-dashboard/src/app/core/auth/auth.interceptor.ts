import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { environment } from '../config/enviroment';
import { AuthService } from './auth';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  // ✅ ما نركبش Authorization على login
  if (req.url.includes('/dashboard/auth/login')) return next(req);

  const token = auth.token();
  if (!token) return next(req);

  const apiBase = String(environment.apiUrl || '').replace(/\/+$/, '');

  // ✅ Attach whenever request URL starts with apiBase
  // سواء نفس origin أو مختلف (4200 vs 4000)
  let shouldAttach = false;

  try {
    // req.url ممكن يكون absolute أو relative
    const absolute = req.url.startsWith('http://') || req.url.startsWith('https://');

    if (absolute) {
      shouldAttach = req.url.startsWith(apiBase);
    } else {
      // لو relative: غالبًا بيبقى /api/...
      // هنركب التوكن لو apiBase فيه /api و الريكوست بيبدأ بـ /api
      const apiPath = new URL(apiBase).pathname.replace(/\/+$/, '');
      shouldAttach =
        req.url.startsWith(apiPath) ||
        req.url.startsWith('/api') ||
        req.url.startsWith('api/') ||
        // ✅ دعم مباشر لو endpoints عندك /dashboard/... بدون /api
        req.url.startsWith('/dashboard');
    }
  } catch {
    // fallback safe
    shouldAttach =
      req.url.startsWith(apiBase) ||
      req.url.startsWith('/api') ||
      req.url.startsWith('/dashboard');
  }

  if (!shouldAttach) return next(req);

  return next(
    req.clone({
      setHeaders: { Authorization: `Bearer ${token}` },
    })
  ).pipe(
    catchError((err) => {
      // Global session-expiry handling: a 401 on an authenticated request means
      // the token is invalid or expired — end the session and send the user to
      // /login (returning them to where they were afterwards). The login
      // endpoint itself is excluded: wrong-password 401s are handled in-page.
      if (
        err instanceof HttpErrorResponse &&
        err.status === 401 &&
        !req.url.includes('/auth/login')
      ) {
        auth.logout();
        const returnUrl = router.url;
        const [path, query = ''] = returnUrl.split('?');
        if (path && path !== '/' && path !== '/login') {
          router.navigate(['/login'], {
            queryParams: query ? { returnUrl: `${path}?${query}` } : { returnUrl: path },
          });
        } else {
          router.navigate(['/login']);
        }
      }
      return throwError(() => err);
    })
  );
};
