import { Component, inject, signal } from '@angular/core';
import { Router, RouterOutlet, RouterLink, RouterLinkActive, NavigationEnd } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { filter } from 'rxjs';
import { AuthService, Role } from './core/auth.service';

interface NavItem { label: string; link: string; roles: Role[]; }
interface NavGroup { label: string; items: NavItem[]; }

// Sidebar navigation, grouped into collapsible sections (2026-12-12).
// Grouping is presentation only: every item keeps its existing route and
// its existing role visibility. A group with no items the signed-in role
// may see is hidden entirely.
const NAV_GROUPS: NavGroup[] = [
  { label: 'Employee Management', items: [
    { label: 'Employees', link: '/employees', roles: ['admin', 'superuser'] },
    { label: 'Departments', link: '/departments', roles: ['admin', 'superuser'] },
  ] },
  { label: 'Attendance Management', items: [
    { label: 'Daily Attendance', link: '/attendance', roles: ['admin', 'superuser'] },
    { label: 'QR Attendance', link: '/qr', roles: ['admin', 'superuser'] },
    { label: 'Guard Duty Roster', link: '/guard-roster', roles: ['admin', 'superuser'] },
  ] },
  { label: 'QR Scanner', items: [
    { label: 'Scan Terminal', link: '/scan', roles: ['guard', 'superuser'] },
  ] },
  { label: 'DTR & Corrections', items: [
    { label: 'Generate DTR', link: '/dtr', roles: ['admin', 'superuser'] },
    { label: 'Correction Requests', link: '/corrections', roles: ['superuser'] },
  ] },
  { label: 'Reports & Logs', items: [
    { label: 'Reports', link: '/reports', roles: ['admin', 'superuser'] },
    { label: 'Activity Logs', link: '/activity', roles: ['admin', 'superuser'] },
  ] },
  { label: 'Administration', items: [
    { label: 'Users', link: '/users', roles: ['superuser'] },
    { label: 'Settings', link: '/settings', roles: ['superuser'] },
  ] },
];

@Component({
  selector: 'app-root', standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, CommonModule, FormsModule],
  template: `
  <ng-container *ngIf="auth.signedIn && !isScan; else outletOnly">
    <div class="topbar">
      <button class="menu-btn" (click)="drawer.set(!drawer())" aria-label="Open navigation">☰</button>
      <strong>SMC DTR SYSTEM</strong>
    </div>
    <div class="drawer-backdrop" *ngIf="drawer()" (click)="drawer.set(false)"></div>
    <nav class="sidebar" [class.open]="drawer()">
      <div style="font-weight:700;padding:.5rem .7rem">SMC DTR SYSTEM</div>
      <div style="font-size:.8rem;padding:0 .7rem .5rem;opacity:.8">{{auth.user?.fullName}} · {{auth.role}}<span *ngIf="auth.viewingAs"> (viewing as)</span></div>
      <div *ngIf="auth.canViewAs" style="padding:0 .7rem .5rem">
        <label style="color:#fff;opacity:.8;margin:0">View as</label>
        <select [ngModel]="auth.role" (ngModelChange)="switchView($event)" style="margin-top:.2rem">
          <option value="superuser">Superuser — everything</option>
          <option value="admin">Admin</option>
          <option value="guard">Guard</option>
          <option value="user">User</option>
        </select>
      </div>
      <a routerLink="/dashboard" routerLinkActive="active" (click)="drawer.set(false)" *ngIf="auth.role==='admin' || auth.role==='superuser'">Dashboard</a>
      <a routerLink="/no-access" routerLinkActive="active" (click)="drawer.set(false)" *ngIf="auth.role==='user'">No access</a>
      <ng-container *ngFor="let g of visibleGroups(); trackBy: trackGroup">
        <button class="nav-group-btn" [class.group-active]="groupActive(g)" (click)="toggleGroup(g.label)">
          <span>{{g.label}}</span><span class="chev" [class.open]="isOpen(g.label)">▾</span>
        </button>
        <div class="nav-submenu" [class.open]="isOpen(g.label)"><div class="nav-submenu-inner">
          <a *ngFor="let i of g.items; trackBy: trackItem" [routerLink]="i.link" routerLinkActive="active" (click)="drawer.set(false)">{{i.label}}</a>
        </div></div>
      </ng-container>
      <div class="sidebar-foot">
        <a href="#" (click)="auth.logout(); $event.preventDefault()">Logout</a>
      </div>
    </nav>
    <div class="main"><router-outlet></router-outlet></div>
  </ng-container>
  <ng-template #outletOnly><router-outlet></router-outlet></ng-template>`,
})
export class AppComponent {
  auth = inject(AuthService); router = inject(Router);
  drawer = signal(false);
  private openGroups = signal<Set<string>>(new Set());
  private currentUrl = signal('');
  private groupsCache: { role: Role | null; groups: NavGroup[] } | null = null;
  // The scan terminal is a standalone kiosk screen — no sidebar, full width,
  // like a dedicated terminal. Every other page keeps the sidebar.
  get isScan(): boolean { return this.router.url.startsWith('/scan'); }

  constructor() {
    // Auto-expand the group that owns the current page, on first load,
    // on refresh, and on every navigation (direct URL included).
    this.router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe((e: any) => {
      this.currentUrl.set(e.urlAfterRedirects);
      this.expandForUrl(e.urlAfterRedirects);
    });
  }
  visibleGroups(): NavGroup[] {
    const role = this.auth.role;
    if (this.groupsCache?.role === role) return this.groupsCache.groups;
    const groups = !role ? [] : NAV_GROUPS
      .map(g => ({ label: g.label, items: g.items.filter(i => i.roles.includes(role)) }))
      .filter(g => g.items.length > 0);
    this.groupsCache = { role, groups };
    return groups;
  }
  trackGroup = (_: number, g: NavGroup) => g.label;
  trackItem = (_: number, i: NavItem) => i.link;
  isOpen(label: string): boolean { return this.openGroups().has(label); }
  toggleGroup(label: string) {
    const next = new Set(this.openGroups());
    next.has(label) ? next.delete(label) : next.add(label);
    this.openGroups.set(next);
  }
  groupActive(g: NavGroup): boolean { return g.items.some(i => this.currentUrl().startsWith(i.link)); }
  private expandForUrl(url: string) {
    const owner = NAV_GROUPS.find(g => g.items.some(i => url.startsWith(i.link)));
    if (!owner || this.openGroups().has(owner.label)) return;
    const next = new Set(this.openGroups());
    next.add(owner.label);
    this.openGroups.set(next);
  }
  async switchView(role: string) {
    try {
      await this.auth.viewAs(role as any);
      this.drawer.set(false);
      this.router.navigate([AuthService.landingFor(this.auth.role)]);
    } catch (e: any) {
      alert(e.error?.error || 'Could not switch view. Please sign in again as Superuser.');
    }
  }
}
