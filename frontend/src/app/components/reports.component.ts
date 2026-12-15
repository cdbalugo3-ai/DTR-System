import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, apiUrl } from '../core/auth.service';
import { PeriodService } from '../core/period.service';
@Component({
  selector: 'app-reports', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <div class="page-head"><h1 style="margin:0">Reports</h1><p style="margin:0;color:var(--muted)">Attendance summaries, derived from the same records as the dashboard, DTR and calendar.</p></div>
  <div class="card">
    <label>Report</label>
    <select [(ngModel)]="kind" (change)="load()"><option value="daily">Daily Attendance Report</option><option value="monthly">Monthly Attendance Report</option><option value="department">Department Attendance Report</option></select>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:flex-end">
      <div *ngIf="kind!=='daily'"><label>Year</label><input type="number" [(ngModel)]="year" style="max-width:110px"></div>
      <div *ngIf="kind!=='daily'"><label>Month</label><input type="number" [(ngModel)]="month" min="1" max="12" style="max-width:80px"></div>
      <div *ngIf="kind==='daily'"><label>Day</label><input type="date" [ngModel]="period.date()" (ngModelChange)="period.setDate($event); load()" style="max-width:180px"></div>
      <div><button class="primary" (click)="load()">Load</button></div>
      <a *ngIf="kind!=='daily'" [href]="apiUrl('/api/reports/export.csv?year='+year+'&month='+month)"><button>Export CSV</button></a>
    </div>
  </div>

  <div class="grid grid3" style="margin-top:1rem" *ngIf="data()">
    <div class="card stat-card"><div class="stat-num">{{summary().employees}}</div><div class="stat-label">Employees in report</div></div>
    <div class="card stat-card"><div class="stat-num" style="color:var(--maroon)">{{summary().present}}</div><div class="stat-label">Present days</div></div>
    <div class="card stat-card"><div class="stat-num" style="color:var(--red)">{{summary().absent}}</div><div class="stat-label">Absent days</div></div>
  </div>

  <div class="card" style="margin-top:1rem" *ngIf="data()">
    <h3 style="margin-top:0">{{title()}}</h3>
    <table *ngIf="kind==='monthly' && data().rows"><tr><th>Employee</th><th>Department</th><th>Present</th><th>Absent</th><th>Total hours</th></tr>
    <tr *ngFor="let r of data().rows"><td>{{r.employee?.full_name}}</td><td>{{r.employee?.department_name || '—'}}</td><td>{{r.presentDays}}</td><td>{{r.absentDays}}</td><td>{{r.totalHours}}</td></tr></table>
    <table *ngIf="kind==='department' && data().rows"><tr><th>Employee</th><th>Department</th><th>Present</th><th>Absent</th><th>Total hours</th></tr>
    <tr *ngFor="let r of data().rows"><td>{{r.full_name}}</td><td>{{r.department || '—'}}</td><td>{{r.presentDays}}</td><td>{{r.absentDays}}</td><td>{{r.totalHours}}</td></tr></table>
    <table *ngIf="kind==='daily' && data().perEmployee"><tr><th>Employee</th><th>Status</th><th>Time in / out</th><th>Total (credited)</th></tr>
    <tr *ngFor="let e of data().perEmployee"><td>{{e.full_name}} ({{e.employee_number}})</td>
    <td><span class="badge" *ngIf="e.countedPresent">Present</span><span class="badge red" *ngIf="e.status==='absent'">Absent</span><span class="badge" *ngIf="e.status==='off-duty'">Off duty</span><span *ngIf="e.presentNoLogout"> — no log out yet</span></td>
    <td><span *ngFor="let p of e.pairs">{{p.timeIn}}–{{p.timeOut || '…'}}; </span></td><td>{{e.totalHours}}</td></tr></table>
    <p *ngIf="!data().rows?.length && !data().perEmployee?.length" style="color:var(--muted);text-align:center">No records for this period.</p>
  </div>`,
})
export class ReportsComponent implements OnInit {
  api = inject(ApiService); apiUrl = apiUrl; period = inject(PeriodService);
  kind = 'monthly'; year = new Date().getFullYear(); month = new Date().getMonth() + 1;
  data = signal<any>(null);
  async ngOnInit() { this.year = this.period.year(); this.month = this.period.month(); await this.load(); }
  async load() {
    if (this.kind === 'daily') this.data.set(await this.api.get(`/api/reports/daily?date=${this.period.date()}`));
    else if (this.kind === 'monthly') this.data.set(await this.api.get(`/api/reports/monthly?year=${this.year}&month=${this.month}`));
    else this.data.set({ rows: await this.api.get(`/api/reports/department?year=${this.year}&month=${this.month}`) });
  }
  title() {
    if (this.kind === 'daily') return `Daily Attendance — ${this.period.date()}`;
    const m = new Date(this.year, this.month - 1, 1).toLocaleString('en-US', { month: 'long' });
    return this.kind === 'monthly' ? `Monthly Attendance — ${m} ${this.year}` : `Department Attendance — ${m} ${this.year}`;
  }
  summary() {
    const d = this.data(); if (!d) return { employees: 0, present: 0, absent: 0 };
    if (this.kind === 'daily') return { employees: d.total ?? 0, present: d.present ?? 0, absent: d.absent ?? 0 };
    const rows = d.rows ?? [];
    return { employees: rows.length, present: rows.reduce((s: number, r: any) => s + (r.presentDays || 0), 0), absent: rows.reduce((s: number, r: any) => s + (r.absentDays || 0), 0) };
  }
}
