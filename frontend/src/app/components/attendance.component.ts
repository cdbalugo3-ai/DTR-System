import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService, apiUrl } from '../core/auth.service';
import { PeriodService } from '../core/period.service';
@Component({
  selector: 'app-attendance', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <div class="page-head"><h1 style="margin:0">Daily Attendance</h1></div>
  <label style="text-align:center">Day</label>
  <input type="date" [ngModel]="period.date()" (ngModelChange)="period.setDate($event); load()" style="max-width:220px;display:block;margin:0 auto">
  <div class="grid grid3" style="margin-top:1rem" *ngIf="day()">
    <div class="card"><div class="stat-label">Total Employees</div><div class="stat-num">{{day().total}}</div></div>
    <div class="card"><div class="stat-label">Present Today</div><div class="stat-num" style="color:var(--maroon)">{{day().present}}</div></div>
    <div class="card"><div class="stat-label">Absent Today</div><div class="stat-num" style="color:var(--red)">{{day().absent}}</div></div>
  </div>
  <div class="card" style="margin-top:1rem" *ngIf="day()">
    <p style="text-align:center;color:var(--muted);font-size:.85rem">● = late (small red dot, next to the time) &nbsp;·&nbsp; red cell = outside the accepted window &nbsp;·&nbsp; credited hours are capped at 8 per day for Regular employees</p>
    <table><tr><th>Employee</th><th>Type</th><th>Schedule</th><th>Status</th><th>Pairs</th><th>Total (credited)</th><th *ngIf="auth.role==='superuser'"></th></tr>
    <tr *ngFor="let e of day().perEmployee"><td>{{e.full_name}} ({{e.employee_number}})</td><td>{{e.attendance_type}}</td><td>{{e.work_schedule === 'hs' ? 'HS 7–12 / 1–5' : '8–12 / 1–5'}}</td>
    <td><span class="badge" *ngIf="e.countedPresent">Present</span><span class="badge red" *ngIf="e.status==='absent'">Absent</span><span class="badge" *ngIf="e.status==='off-duty'">Off duty</span><span class="badge" *ngIf="e.status==='not-yet-recorded'">Not yet recorded</span><span *ngIf="e.presentNoLogout"> — no log out yet</span></td>
    <td><span *ngFor="let p of e.pairs"><span [class.out-window]="p.inOutOfWindow">{{p.timeIn}}<span class="late-dot" *ngIf="p.inLate"> ●</span></span>–<span [class.out-window]="p.outOutOfWindow">{{p.timeOut || '…'}}</span>; </span></td><td>{{e.totalHours}}</td>
    <td *ngIf="auth.role==='superuser'"><button (click)="openManual(e)">Add / edit logout</button></td></tr></table>
  </div>
  <div class="card" style="margin-top:1rem" *ngIf="day()">
    <h3 style="margin-top:0;text-align:center">Time In / Out Log — Guard on Duty</h3>
    <table><tr><th>Time</th><th>Employee</th><th>In/Out</th><th>Guard on duty</th><th *ngIf="auth.role==='superuser'"></th></tr>
    <tr *ngFor="let g of day().guardLog"><td>{{g.occurred_at | date:'shortTime'}}</td><td>{{g.employee_id}}</td><td>{{g.kind}}{{g.auto ? ' (auto)' : ''}}</td>
    <td>{{g.guardOnDuty ? g.guardOnDuty.name + ' ' + g.guardOnDuty.slot : 'none declared'}}</td>
    <td *ngIf="auth.role==='superuser'"><button (click)="deleteEntry(g)">Delete</button></td></tr></table>
    <p *ngIf="auth.role==='superuser'" style="color:var(--muted);font-size:.85rem;text-align:center">Superuser: deleting a time in/out removes it, so that employee can scan again for the same slot. The deletion is written to the audit log.</p>
  </div>
  <div class="card" style="margin-top:1rem" *ngIf="auth.role==='superuser'">
    <h3 style="margin-top:0;text-align:center">Encode / Part-time Times / CSV</h3>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
      <div><label>Employee</label><select [(ngModel)]="enc.employeeId"><option *ngFor="let e of employees()" [value]="e.id">{{e.full_name}}</option></select></div>
      <div><label>Time In</label><input [(ngModel)]="enc.timeIn" placeholder="08:00"></div>
      <div><label>Time Out</label><input [(ngModel)]="enc.timeOut" placeholder="17:00"></div>
      <div><label>Note / Class</label><input [(ngModel)]="enc.note"></div>
    </div>
    <div style="display:flex;gap:.5rem;margin-top:.5rem;flex-wrap:wrap;justify-content:center">
      <button class="primary" (click)="encode()">Encode Time In</button>
      <button (click)="encodeOut()">Encode Time Out</button>
      <button (click)="times()">Part-time Times</button>
      <button (click)="downloadTemplate()">Upload template</button>
    </div>
    <textarea [(ngModel)]="csv" rows="3" placeholder="Paste attendance CSV to import"></textarea>
    <button (click)="uploadCsv()">Import CSV</button>
    <p *ngIf="csvResult()">Imported {{csvResult().imported}} · Failed {{csvResult().failed}}</p>
  </div>

  <div style="text-align:center;margin-top:1rem"><a [href]="apiUrl('/api/attendance/export?date='+period.date())"><button>Download CSV</button></a></div>

  <!-- Superuser manual logout — pop-up modal, reason required. -->
  <div class="modal-backdrop" *ngIf="manualOpen()" (click)="manualOpen.set(false)">
    <div class="modal" (click)="$event.stopPropagation()">
      <div class="modal-head"><h3>Add / edit logout — {{manualEmp()?.full_name}}</h3><button class="close" (click)="manualOpen.set(false)">×</button></div>
      <p style="color:var(--muted)">Superuser only. The original record is kept in the audit log; a reason is required.</p>
      <label>Which logout</label>
      <select [(ngModel)]="manual.slot"><option value="morning_out">Morning Out</option><option value="afternoon_out">Afternoon Out</option></select>
      <label>Time</label><input [(ngModel)]="manual.time" placeholder="12:15">
      <label>Reason (required)</label><input [(ngModel)]="manual.reason" placeholder="e.g. employee forgot to log out, confirmed by guard">
      <p *ngIf="manualErr()" style="color:var(--red)">{{manualErr()}}</p>
      <div style="display:flex;gap:.5rem;justify-content:center;margin-top:1rem"><button class="primary" (click)="saveManual()">Save logout</button><button (click)="manualOpen.set(false)">Cancel</button></div>
    </div>
  </div>`,
})
export class AttendanceComponent implements OnInit {
  api = inject(ApiService); apiUrl = apiUrl; auth = inject(AuthService); period = inject(PeriodService);
  day = signal<any>(null); employees = signal<any[]>([]); csv = ''; csvResult = signal<any>(null);
  enc: any = { employeeId: '', timeIn: '', timeOut: '', note: '' };
  manualOpen = signal(false); manualEmp = signal<any>(null); manualErr = signal('');
  manual: any = { slot: 'morning_out', time: '', reason: '' };
  async ngOnInit() { this.employees.set(await this.api.get('/api/employees')); await this.load(); }
  async load() { this.day.set(await this.api.get(`/api/attendance/day?date=${this.period.date()}`)); }
  async encode() { await this.api.post('/api/attendance/encode', { employeeId: this.enc.employeeId, date: this.period.date(), kind: 'in', time: this.enc.timeIn, note: this.enc.note }); await this.load(); }
  async encodeOut() { await this.api.post('/api/attendance/encode', { employeeId: this.enc.employeeId, date: this.period.date(), kind: 'out', time: this.enc.timeOut, note: this.enc.note }); await this.load(); }
  async times() { await this.api.post('/api/attendance/times', { employeeId: this.enc.employeeId, date: this.period.date(), timeIn: this.enc.timeIn, timeOut: this.enc.timeOut, note: this.enc.note }); await this.load(); }
  downloadTemplate() { window.open(apiUrl('/api/attendance/template'), '_blank'); }
  async uploadCsv() { this.csvResult.set(await this.api.post('/api/attendance/csv', { csv: this.csv })); await this.load(); }
  async deleteEntry(g: any) {
    if (!confirm(`Delete this ${g.kind} entry (${g.employee_id}, ${new Date(g.occurred_at).toLocaleTimeString()})? The employee can then scan again for the same slot.`)) return;
    await this.api.del(`/api/attendance/entry/${g.id}`); await this.load();
  }
  openManual(e: any) { this.manualEmp.set(e); this.manual = { slot: 'morning_out', time: '', reason: '' }; this.manualErr.set(''); this.manualOpen.set(true); }
  async saveManual() {
    if (!this.manual.reason.trim()) { this.manualErr.set('A reason is required.'); return; }
    try {
      await this.api.post('/api/attendance/manual-logout', { employeeId: this.manualEmp().id, date: this.period.date(), slot: this.manual.slot, time: this.manual.time, reason: this.manual.reason });
      this.manualOpen.set(false); await this.load();
    } catch (e: any) { this.manualErr.set(e.error?.error || 'Could not save logout.'); }
  }
}
