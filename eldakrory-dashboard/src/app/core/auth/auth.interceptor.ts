import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { environment } from '../config/enviroment';
import { AuthService } from './auth';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);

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
  );
};
