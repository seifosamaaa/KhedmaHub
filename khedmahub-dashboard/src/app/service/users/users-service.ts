import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../core/config/enviroment';

export type UserRole = 'admin' | 'user';

export interface AdminUser {
  id: number;
  email: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface UsersListResponse {
  total: number;
  limit: number;
  offset: number;
  items: AdminUser[];
}

/** Role counts from the dashboard `admins` table (Clients are excluded). */
export interface UsersStats {
  total: number;
  admins: number;
  users: number;
  other?: number;
}

export interface CreateUserDto {
  email: string;
  password: string;
  role: UserRole;
}

export interface UpdateUserDto {
  email?: string;
  password?: string;
  role?: UserRole;
}

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly base = String(environment.apiUrl || '').replace(/\/+$/, '');

  constructor(private http: HttpClient) {}

  listUsers(opts: { q?: string; role?: UserRole | ''; limit?: number; offset?: number }): Observable<UsersListResponse> {
    let params = new HttpParams();
    if (opts.q) params = params.set('q', opts.q);
    if (opts.role) params = params.set('role', opts.role);
    if (opts.limit != null) params = params.set('limit', String(opts.limit));
    if (opts.offset != null) params = params.set('offset', String(opts.offset));

    return this.http.get<UsersListResponse>(`${this.base}/dashboard/auth/users`, { params });
  }

  getUsersStats(): Observable<UsersStats> {
    return this.http.get<UsersStats>(`${this.base}/dashboard/auth/users/stats`);
  }

  createUser(dto: CreateUserDto): Observable<{ admin: AdminUser }> {
    return this.http.post<{ admin: AdminUser }>(`${this.base}/dashboard/auth/users`, dto);
  }

  updateUser(id: number, dto: UpdateUserDto): Observable<{ admin: AdminUser }> {
    return this.http.put<{ admin: AdminUser }>(`${this.base}/dashboard/auth/users/${id}`, dto);
  }

  deleteUser(id: number): Observable<{ ok: boolean }> {
    return this.http.delete<{ ok: boolean }>(`${this.base}/dashboard/auth/users/${id}`);
  }
}
