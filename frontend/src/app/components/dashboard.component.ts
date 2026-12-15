import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, AuthService } from '../core/auth.service';
import { PeriodService } from '../core/period.service';
// Dashboard, redesigned 2026-12-15 after the user's reference image:
// greeting hero with live Philippine time, icon stat cards, quick
// actions, guard-on-duty strip, calendar month grid, donut overview.
@Component({
  selector: 'app-dashboard', standalone: true, imports: [CommonModule, FormsModule, RouterLink],
  template: `
  <div class="hero">
    <div>
      <h1>{{greeting()}},<br><span class="maroon-text">{{roleLabel()}}!</span></h1>
      <div class="hero-rule"></div>
      <p class="hero-clock">🕐 {{now() | date:'h:mm:ss a'}}&nbsp; Philippine Standard Time</p>
    </div>
    <div class="hero-photo"></div>
  </div>

  <div class="grid grid3" *ngIf="ov()">
    <div class="card stat-card">
      <span class="stat-icon">👥</span>
      <div><div class="stat-num">{{ov().total}}</div><div class="stat-label">Total Employees</div></div>
    </div>
    <div class="card stat-card">
      <span class="stat-icon check">✓</span>
      <div><div class="stat-num">{{ov().present}} <span class="pct-pill">{{pct(ov().present)}}%</span></div>
      <div class="stat-label">Present Today</div>
      <small class="muted">{{ov().notYetRecorded}} not yet recorded</small></div>
    </div>
    <div class="card stat-card">
      <span class="stat-icon cross">✕</span>
      <div><div class="stat-num">{{ov().absent}} <span class="pct-pill">{{pct(ov().absent)}}%</span></div>
      <div class="stat-label">Absent Today</div>
      <small class="muted" *ngIf="ov().nonWorking">{{ov().holiday ? 'Holiday' : 'Weekend'}} — regular employees off</small></div>
    </div>
  </div>

  <div class="card quick-actions">
    <strong>⚡ Quick Actions</strong>
    <button routerLink="/employees">👥 Manage Employees</button>
    <button routerLink="/dtr">🗓 Generate DTR</button>
    <button routerLink="/reports">📊 View Reports</button>
    <button routerLink="/corrections" *ngIf="auth.role==='superuser'">🛡 Review Corrections</button>
  </div>

  <div class="card guard-strip" *ngIf="ov()">
    <span>🛡 <strong>GUARD ON DUTY NOW</strong>&nbsp;&nbsp;{{guardNow() || 'None declared for this time'}}</span>
    <a routerLink="/guard-roster">Roster →</a>
  </div>

  <div class="dash-grid">
    <div class="card">
      <div class="cal-head">
        <strong>🗓 Attendance Calendar</strong>
        <span class="cal-nav"><button (click)="prevMonth()">‹</button> {{monthName()}} <button (click)="nextMonth()">›</button></span>
      </div>
      <div class="cal-grid cal-dow"><span *ngFor="let d of ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']">{{d}}</span></div>
      <div class="cal-grid">
        <span *ngFor="let c of cells()" class="cal-cell" [class.muted-cell]="!c.inMonth" [class.weekend]="c.weekend"
              [class.selected]="c.date===period.date()" (click)="c.inMonth && changeDate(c.date)">
          <span class="cal-day" [class.today]="c.date===todayStr()">{{c.day}}</span>
          <span class="cal-dots" *ngIf="c.inMonth">
            <span *ngIf="c.present" class="dot-present">● {{c.present}}</span>
            <span *ngIf="c.absent" class="dot-absent">● {{c.absent}}</span>
          </span>
        </span>
      </div>
      <p class="muted" style="font-size:.82rem;margin:.5rem 0 0">● present &nbsp; <span class="dot-absent">● absent</span> &nbsp;·&nbsp; click a day to view it</p>
    </div>

    <div class="card" *ngIf="ov()">
      <div class="cal-head"><strong>📊 Attendance Overview</strong><button class="pct-pill today-btn" (click)="changeDate(todayStr())">{{ov().date === todayStr() ? 'Today' : ov().date + ' · back to today'}}</button></div>
      <p class="muted" style="margin:.2rem 0 .8rem">{{ov().date | date:'EEEE, MMMM d, y'}} · All employees</p>
      <div class="donut-wrap">
        <svg viewBox="0 0 120 120" class="donut">
          <circle cx="60" cy="60" r="48" class="donut-bg"></circle>
          <circle cx="60" cy="60" r="48" class="donut-seg seg-absent" [attr.stroke-dasharray]="seg(ov().present, ov().absent)" [attr.stroke-dashoffset]="segOffset(ov().present)"></circle>
          <circle cx="60" cy="60" r="48" class="donut-seg seg-present" [attr.stroke-dasharray]="seg(0, ov().present)"></circle>
          <text x="60" y="58" text-anchor="middle" class="donut-pct">{{pct(ov().present)}}%</text>
          <text x="60" y="74" text-anchor="middle" class="donut-cap">Attendance</text>
          <text x="60" y="86" text-anchor="middle" class="donut-cap">Rate</text>
        </svg>
        <div class="donut-legend">
          <p><span class="legend-dot" style="background:var(--maroon)"></span> Present <strong>{{ov().present}}</strong></p>
          <p><span class="legend-dot" style="background:#c0392b"></span> Absent <strong>{{ov().absent}}</strong></p>
          <p><span class="legend-dot" style="background:#d8d2d2"></span> Not yet recorded <strong>{{ov().notYetRecorded}}</strong></p>
          <p class="muted">Working hours today <strong class="maroon-text">{{workingHours()}} hrs</strong></p>
          <p class="muted" *ngIf="ov().presentNoLogout">Present — no log out yet <strong>{{ov().presentNoLogout}}</strong></p>
        </div>
      </div>
      <a routerLink="/attendance">View today's attendance →</a>
    </div>
  </div>`,
})
export class DashboardComponent implements OnInit, OnDestroy {
  api = inject(ApiService); auth = inject(AuthService); period = inject(PeriodService);
  ov = signal<any>(null); calendar = signal<any[]>([]); activity = signal<any[]>([]); guardNow = signal('');
  now = signal(new Date());
  private timer: any;
  async ngOnInit() {
    this.timer = setInterval(() => this.now.set(new Date()), 1000);
    await this.load();
  }
  ngOnDestroy() { clearInterval(this.timer); }
  greeting(): string { const h = this.now().getHours(); return h < 12 ? 'Good Morning' : h < 18 ? 'Good Afternoon' : 'Good Evening'; }
  roleLabel(): string { const r = this.auth.role || ''; return r.charAt(0).toUpperCase() + r.slice(1); }
  todayStr(): string { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()); }
  pct(n: number): number { const t = this.ov()?.total || 0; return t ? Math.round((n / t) * 100) : 0; }
  workingHours(): string {
    const mins = (this.ov()?.perEmployee ?? []).reduce((s: number, e: any) => s + (e.totalMinutes || 0), 0);
    return (mins / 60).toFixed(1);
  }
  // Donut segment dash for `count` of total; offset starts it after `offsetCount`.
  seg(_offsetCount: number, count: number): string {
    const C = 2 * Math.PI * 48; const t = this.ov()?.total || 0;
    if (!t || !count) return `0 ${C}`;
    const len = (count / t) * C;
    return `${len} ${C - len}`;
  }
  segOffset(offsetCount: number): number {
    const C = 2 * Math.PI * 48; const t = this.ov()?.total || 0;
    return t ? -(offsetCount / t) * C : 0;
  }
  monthName(): string {
    return new Date(Date.UTC(this.period.year(), this.period.month() - 1, 1))
      .toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }
  cells(): any[] {
    const y = this.period.year(), m = this.period.month();
    const first = new Date(Date.UTC(y, m - 1, 1));
    const startDow = first.getUTCDay();
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const prevDim = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
    const byDate = new Map(this.calendar().map((d: any) => [d.date, d]));
    const out: any[] = [];
    for (let i = startDow - 1; i >= 0; i--) out.push({ day: prevDim - i, inMonth: false, date: '', weekend: false });
    for (let d = 1; d <= dim; d++) {
      const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      const rec: any = byDate.get(date) ?? {};
      out.push({ day: d, inMonth: true, date, weekend: dow === 0 || dow === 6, present: rec.present ?? 0, absent: rec.absent ?? 0 });
    }
    let next = 1;
    while (out.length % 7) out.push({ day: next++, inMonth: false, date: '', weekend: false });
    return out;
  }
  async load() {
    const ov: any = await this.api.get(`/api/attendance/overview?date=${this.period.date()}`);
    this.ov.set(ov);
    const guard = ov.perEmployee.find((e: any) => e.attendance_type === 'guard' && e.countedPresent);
    this.guardNow.set(guard ? `${guard.full_name} (${guard.employee_number})` : '');
    const rep: any = await this.api.get(`/api/attendance/calendar?year=${this.period.year()}&month=${this.period.month()}`);
    this.calendar.set(rep.days || []);
  }
  changeDate(d: string) { this.period.setDate(d); this.load(); }
  prevMonth() { const m = this.period.month() - 1; this.period.setMonth(m === 0 ? this.period.year() - 1 : this.period.year(), m === 0 ? 12 : m); this.load(); }
  nextMonth() { const m = this.period.month() + 1; this.period.setMonth(m === 13 ? this.period.year() + 1 : this.period.year(), m === 13 ? 1 : m); this.load(); }
}
