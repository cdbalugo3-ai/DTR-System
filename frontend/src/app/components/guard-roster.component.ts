import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService } from '../core/auth.service';
import { PeriodService } from '../core/period.service';
// Guard Duty Roster. Every employee whose Attendance Type is Guard (set
// in Employees) appears here automatically — declare their duty slot
// per day. A declared slot is what makes the guard count for the day:
// scan in during the duty = Present; no scan by slot end = Absent.
// Guards have their own duty time in/out (alternating scans), separate
// from the Regular AM/PM slots.
@Component({
  selector: 'app-guard-roster', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <h1>Guard Duty Roster</h1>
  <label>Day</label><input type="date" [ngModel]="period.date()" (ngModelChange)="period.setDate($event); load()" style="max-width:220px">
  <div class="card" style="margin-top:1rem">
    <h3 style="margin-top:0">Guards</h3>
    <p *ngIf="!guards().length" style="color:var(--muted)">No guard-type employees yet. Add one in <strong>Employees</strong> with Attendance Type = <strong>Guard</strong> — they will appear here automatically, ready for a duty slot.</p>
    <p *ngIf="guards().length" style="margin:.2rem 0">
      <span *ngFor="let g of guards()" class="badge" style="margin-right:.4rem">{{g.full_name}} ({{g.employee_number}})</span>
    </p>
  </div>
  <div class="card" style="margin-top:1rem" *ngIf="auth.role==='superuser'">
    <h3 style="margin-top:0">Declare a duty slot</h3>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
      <div><label>Guard</label><select [(ngModel)]="f.employeeId"><option *ngFor="let e of guards()" [value]="e.id">{{e.full_name}}</option></select></div>
      <div><label>Start</label><select [(ngModel)]="f.startTime" (ngModelChange)="syncEnd()"><option *ngFor="let s of slots()" [value]="s.start">{{s.start}}–{{s.end}}</option></select></div>
      <div><label>End</label><input [(ngModel)]="f.endTime" placeholder="12:00"></div>
      <div><label>Post (optional)</label><input [(ngModel)]="f.post" placeholder="Gate 1"></div>
    </div>
    <p style="color:var(--muted);font-size:.85rem">Standard blocks: 12–4 AM, 4–8 AM, 8 AM–12 PM, 12–4 PM, 4–8 PM, 8 PM–12 AM. Custom end time allowed; overnight slots are not supported. The declared slot counts for the guard's day: time in during duty = Present, no time in by slot end = Absent.</p>
    <p *ngIf="err()" style="color:var(--red)">{{err()}}</p>
    <button class="primary" (click)="add()" [disabled]="!guards().length">Add slot</button>
  </div>
  <div class="card" style="margin-top:1rem"><table><tr><th>Guard</th><th>Slot</th><th>Post</th><th></th></tr>
  <tr *ngFor="let s of list()"><td>{{s.full_name}} ({{s.employee_number}})</td><td>{{fmt(s.start_time)}}–{{fmt(s.end_time)}}</td><td>{{s.post}}</td><td><button (click)="remove(s)" *ngIf="auth.role==='superuser'">Remove</button></td></tr></table>
  <p *ngIf="!list().length" style="color:var(--muted);text-align:center">No duty slots declared for this day.</p></div>`,
})
export class GuardRosterComponent implements OnInit {
  api = inject(ApiService); auth = inject(AuthService); period = inject(PeriodService);
  guards = signal<any[]>([]); slots = signal<any[]>([]); list = signal<any[]>([]); err = signal('');
  f: any = { employeeId: '', startTime: '08:00', endTime: '12:00', post: '' };
  async ngOnInit() {
    const emps: any = await this.api.get('/api/employees');
    this.guards.set(emps.filter((e: any) => e.attendance_type === 'guard'));
    if (this.guards().length) this.f.employeeId = this.guards()[0].id;
    this.slots.set(await this.api.get('/api/guard-roster/standard-slots'));
    this.syncEnd();
    await this.load();
  }
  fmt(v: string): string { const s = String(v).slice(0, 5); return s === '23:59' ? '24:00' : s; }
  syncEnd() {
    const slot = this.slots().find((s: any) => s.start === this.f.startTime);
    if (slot) this.f.endTime = slot.end;
  }
  async load() { this.list.set(await this.api.get(`/api/guard-roster?date=${this.period.date()}`)); }
  async add() {
    this.err.set('');
    if (!this.f.employeeId) { this.err.set('Choose a guard first. If the list is empty, add an employee with Attendance Type = Guard.'); return; }
    try {
      await this.api.post('/api/guard-roster', { employeeId: this.f.employeeId, date: this.period.date(), startTime: this.f.startTime, endTime: this.f.endTime, post: this.f.post });
      await this.load();
    } catch (e: any) { this.err.set(e.error?.error || 'Could not add the slot.'); }
  }
  async remove(s: any) {
    this.err.set('');
    try { await this.api.del(`/api/guard-roster/${s.id}`); await this.load(); }
    catch (e: any) { this.err.set(e.error?.error || 'Could not remove the slot.'); }
  }
}
