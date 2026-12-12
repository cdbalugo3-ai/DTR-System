import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../core/auth.service';
import { PeriodService } from '../core/period.service';
@Component({
  selector: 'app-dashboard', standalone: true, imports: [CommonModule, FormsModule, RouterLink],
  template: `
  <h1 style="margin-top:0">Dashboard</h1>
  <div class="no-print" style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:1rem">
    <button class="primary" routerLink="/employees">Manage Employees</button>
    <button routerLink="/dtr">Generate DTR</button>
    <button routerLink="/reports">View Reports</button>
    <button routerLink="/corrections">Review Correction Requests</button>
  </div>
  <label>Day</label>
  <input type="date" [ngModel]="period.date()" (ngModelChange)="changeDate($event)" style="max-width:220px">
  <div class="grid grid3" style="margin-top:1rem" *ngIf="ov()">
    <div class="card"><div class="stat-label">Total Employees</div><div class="stat-num">{{ov().total}}</div></div>
    <div class="card"><div class="stat-label">Present Today</div><div class="stat-num" style="color:var(--maroon)">{{ov().present}}</div></div>
    <div class="card"><div class="stat-label">Absent Today</div><div class="stat-num" style="color:var(--red)">{{ov().absent}}</div></div>
  </div>
  <div class="card" style="margin-top:1rem" *ngIf="ov()">
    <strong>Guard on duty now</strong>
    <p>{{guardNow() || 'No guard on duty at this moment.'}}</p>
    <strong>Attendance Overview — {{ov().date}}</strong>
    <p>Present {{ov().present}} · Absent {{ov().absent}} · Not yet recorded {{ov().notYetRecorded}} · Present — no log out yet {{ov().presentNoLogout}}</p>
    <p style="color:var(--muted)">Donut values: Present {{ov().present}}, Absent {{ov().absent}}, Not yet recorded {{ov().notYetRecorded}}</p>
  </div>
  <div class="card" style="margin-top:1rem">
    <strong>Attendance Calendar — {{period.year()}}-{{period.month() | number:'2.0'}}</strong>
    <div style="display:flex;gap:.5rem;margin:.5rem 0">
      <button (click)="prevMonth()">‹ Prev</button><button (click)="nextMonth()">Next ›</button>
    </div>
    <table><tr><th>Day</th><th>Present</th><th>Absent</th><th>Not yet recorded</th></tr>
    <tr *ngFor="let d of calendar()" (click)="changeDate(d.date)" style="cursor:pointer">
      <td>{{d.date}} <span class="badge" *ngIf="d.present">Present {{d.present}}</span> <span class="badge red" *ngIf="d.absent">Absent {{d.absent}}</span></td>
      <td>{{d.present}}</td><td>{{d.absent}}</td><td>{{d.notYetRecorded}}</td>
    </tr></table>
    <p style="color:var(--muted);font-size:.85rem">Click a date to open Daily Attendance for that date.</p>
  </div>
  <div class="card" style="margin-top:1rem">
    <div style="display:flex;justify-content:space-between;align-items:center"><strong>Recent Activity</strong><a routerLink="/activity">View All</a></div>
    <p *ngFor="let a of activity()">{{a.created_at | date:'short'}} — {{a.actor_name}}: {{a.action}}</p>
  </div>`,
})
export class DashboardComponent implements OnInit {
  api = inject(ApiService); period = inject(PeriodService);
  ov = signal<any>(null); calendar = signal<any[]>([]); activity = signal<any[]>([]); guardNow = signal('');
  async ngOnInit() { await this.load(); const a: any = await this.api.get('/api/activity'); this.activity.set(a.slice(0, 8)); }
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
