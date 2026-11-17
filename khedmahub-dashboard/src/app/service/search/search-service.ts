import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';
import { environment } from '../../core/config/enviroment';

/** Searchable resource types (mirrors the backend group allowlist). */
export type SearchGroupType =
  | 'client'
  | 'provider'
  | 'order'
  | 'service'
  | 'craft'
  | 'serviceCategory'
  | 'user';

/** One result row inside a resource group (backend sends only safe fields). */
export interface SearchResultItem {
  id: number | string;
  title?: string;
  meta?: string;
  /** Provider lifecycle status (backend sends it as its own field). */
  status?: string;
  /** Dashboard role (users group only). */
  role?: string;
  /** Where this record navigates to (listing page + prefilled search term). */
  nav?: { path: string; q?: string };
  [key: string]: unknown;
}

/** Results grouped by resource type, in a stable backend-defined order. */
export interface SearchGroup {
  type: SearchGroupType | 'section';
  items: SearchResultItem[];
}

export interface GlobalSearchResponse {
  q: string;
  /** Echoed when the request narrowed the search to a single resource type. */
  type?: string;
  groups: SearchGroup[];
}

@Injectable({ providedIn: 'root' })
export class GlobalSearchService {
  private readonly base = String(environment.apiUrl || '').replace(/\/+$/, '');
  private readonly router = inject(Router);

  constructor(private http: HttpClient) {}

  /**
   * Unified backend search — one request for all resource groups, or only the
   * given `type` (context-aware header search on resource pages).
   */
  search(q: string, limit = 5, type?: SearchGroupType): Observable<GlobalSearchResponse> {
    let params = new HttpParams().set('q', q);
    params = params.set('limit', String(limit));
    if (type) params = params.set('type', type);
    return this.http.get<GlobalSearchResponse>(`${this.base}/dashboard/search`, { params });
  }

  /**
   * Clean-URL handoff, step 2: after a page has consumed the `?q=` transport
   * parameter and initialized its search, remove ONLY that parameter with a
   * `replaceUrl` navigation (no history entry, no full reload). Other query
   * parameters (action / craft / catalog / categoryId …) are preserved via
   * `queryParamsHandling: 'merge'`.
   */
  clearQParam(route: ActivatedRoute): void {
    if (!route.snapshot.queryParamMap.has('q')) return;

    void this.router.navigate([], {
      relativeTo: route,
      queryParams: { q: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
