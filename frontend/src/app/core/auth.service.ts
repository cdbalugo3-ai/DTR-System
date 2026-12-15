import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpInterceptorFn } from '@angular/common/http';
import { Router } from '@angular/router';
import { environment } from '../../environments/environment';
export type Role = 'superuser' | 'admin' | 'guard' | 'user';
export interface User { id: string; username: string; role: Role; fullName: string; employeeNumber?: string | null; viewAs?: boolean; originalRole?: Role; }
@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient); private router = inject(Router);
  token: string | null = localStorage.getItem('smc_token') || sessionStorage.getItem('smc_token');
  user: User | null = null;
  constructor() { try { this.user = JSON.parse(localStorage.getItem('smc_user') || sessionStorage.getItem('smc_user') || 'null'); } catch { this.user = null; } }
  get signedIn(): boolean { return !!this.token; }
  get role(): Role | null { return this.user?.role ?? null; }
  // The role the Superuser really is (view-as previews another role's screens).
  get realRole(): Role | null { return this.user?.originalRole ?? this.user?.role ?? null; }
  get viewingAs(): boolean { return !!this.user?.viewAs; }
  get canViewAs(): boolean { return this.realRole === 'superuser'; }
  static landingFor(role: Role | null): string {
    if (role === 'guard') return '/scan';
    if (role === 'user') return '/no-access'; // User accounts have no system access (QR only).
    return '/dashboard';
  }
  private saveSession(token: string, user: User, rememberMe: boolean) {
    this.token = token; this.user = user;
    const store = rememberMe ? localStorage : sessionStorage;
    store.setItem('smc_token', token); store.setItem('smc_user', JSON.stringify(user));
  }
  // Superuser only: preview the system as Admin / Guard / User. The server
  // issues a token carrying that role, so backend checks see it too.
  // Switching back to Superuser restores the original token.
  async viewAs(role: Role) {
    if (role === 'superuser') {
      const origToken = localStorage.getItem('smc_orig_token') || sessionStorage.getItem('smc_orig_token');
      const origUser = localStorage.getItem('smc_orig_user') || sessionStorage.getItem('smc_orig_user');
      if (origToken && origUser) {
        this.token = origToken; this.user = JSON.parse(origUser);
        localStorage.setItem('smc_token', origToken); localStorage.setItem('smc_user', origUser);
        localStorage.removeItem('smc_orig_token'); localStorage.removeItem('smc_orig_user');
        sessionStorage.removeItem('smc_orig_token'); sessionStorage.removeItem('smc_orig_user');
        return;
      }
    } else if (!this.viewingAs) {
      localStorage.setItem('smc_orig_token', this.token || '');
      localStorage.setItem('smc_orig_user', JSON.stringify(this.user));
    }
    const r: any = await this.http.post('/api/auth/view-as', { role }).toPromise();
    this.saveSession(r.token, r.user, !!localStorage.getItem('smc_token'));
  }
  async status(): Promise<{ setupRequired: boolean }> { return this.http.get<{ setupRequired: boolean }>('/api/auth/status').toPromise() as any; }
  async setup(username: string, password: string, fullName: string) { return this.http.post('/api/auth/setup', { username, password, fullName }).toPromise(); }
  async login(identifier: string, password: string, rememberMe: boolean) {
    const r: any = await this.http.post('/api/auth/login', { identifier, password, rememberMe }).toPromise();
    this.token = r.token; this.user = r.user;
    const store = rememberMe ? localStorage : sessionStorage;
    store.setItem('smc_token', r.token); store.setItem('smc_user', JSON.stringify(r.user));
    return r;
  }
  async forgot(identifier: string) { return this.http.post('/api/auth/forgot', { identifier }).toPromise(); }
  logout() { for (const k of ['smc_token','smc_user','smc_orig_token','smc_orig_user']) { localStorage.removeItem(k); sessionStorage.removeItem(k); } this.token = null; this.user = null; this.router.navigate(['/login']); }
}
// Prefix a relative API path with the environment's API base URL.
// Development: '' (dev proxy). Production: the Render backend URL.
export const apiUrl = (path: string): string => environment.apiBaseUrl + path;
export const apiBaseInterceptor: HttpInterceptorFn = (req, next) =>
  next(req.url.startsWith('/api') ? req.clone({ url: apiUrl(req.url) }) : req);
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = localStorage.getItem('smc_token') || sessionStorage.getItem('smc_token');
  return next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req);
};
@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  get<T>(url: string): Promise<T> { return this.http.get<T>(url).toPromise() as Promise<T>; }
  post<T>(url: string, body: any = {}): Promise<T> { return this.http.post<T>(url, body).toPromise() as Promise<T>; }
  patch<T>(url: string, body: any = {}): Promise<T> { return this.http.patch<T>(url, body).toPromise() as Promise<T>; }
  put<T>(url: string, body: any = {}): Promise<T> { return this.http.put<T>(url, body).toPromise() as Promise<T>; }
  del<T>(url: string): Promise<T> { return this.http.delete<T>(url).toPromise() as Promise<T>; }
}
