import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../core/config/enviroment';

export interface ClientRow {
  id: number;
  name: string;
  phone?: string | null;

  area?: string | null;
  address?: string | null;

  lat?: number | null;
  lng?: number | null;

  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ClientsListResponse {
  total: number;
  limit: number;
  offset: number;
  items: ClientRow[];
}

export interface CreateClientDto {
  name: string;
  phone: string;
  password: string;
  area?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}

/** Explicit edit payload — credentials and ids are never part of an update. */
export interface UpdateClientDto {
  name?: string;
  phone?: string;
  area?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}

@Injectable({ providedIn: 'root' })
export class ClientsService {
  private readonly base = `${environment.apiUrl}`;

  constructor(private http: HttpClient) {}

  // GET /api/dashboard/clients?q=&limit=&offset=
  listClients(opts: { q?: string; limit?: number; offset?: number }): Observable<ClientsListResponse> {
    let params = new HttpParams();

    const q = String(opts.q || '').trim();
    if (q) params = params.set('q', q);
    if (opts.limit != null) params = params.set('limit', String(opts.limit));
    if (opts.offset != null) params = params.set('offset', String(opts.offset));

    return this.http.get<ClientsListResponse>(`${this.base}/dashboard/clients`, { params });
  }

  // POST /api/dashboard/clients
  createClient(dto: CreateClientDto): Observable<{ client: ClientRow }> {
    return this.http.post<{ client: ClientRow }>(`${this.base}/dashboard/clients`, dto);
  }

  // PATCH /api/dashboard/clients/:id
  updateClient(id: number, dto: UpdateClientDto): Observable<{ client: ClientRow }> {
    return this.http.patch<{ client: ClientRow }>(`${this.base}/dashboard/clients/${id}`, dto);
  }

  // DELETE /api/dashboard/clients/:id
  deleteClient(id: number): Observable<{ ok: boolean }> {
    return this.http.delete<{ ok: boolean }>(`${this.base}/dashboard/clients/${id}`);
  }
}
