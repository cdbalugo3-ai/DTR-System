import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService } from '../core/auth.service';
import { PeriodService } from '../core/period.service';
@Component({
  selector: 'app-guard-roster', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <h1>Guard Duty Roster</h1>
  <label>Day</label><input type="date" [ngModel]="period.date()" (ngModelChange)="period.setDate($event); load()" style="max-width:220px">
  <div class="card" style="margin-top:1rem" *ngIf="auth.role==='superuser'">
    <h3 style="margin-top:0">Declare a duty slot</h3>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
      <div><label>Guard</label><select [(ngModel)]="f.employeeId"><option *ngFor="let e of guards()" [value]="e.id">{{e.full_name}}</option></select></div>
      <div><label>Start</label><select [(ngModel)]="f.startTime"><option *ngFor="let s of slots()" [value]="s.start">{{s.start}}–{{s.end}}</option></select></div>
      <div><label>End</label><input [(ngModel)]="f.endTime" placeholder="12:00"></div>
      <div><label>Post (optional)</label><input [(ngModel)]="f.post" placeholder="Gate 1"></div>
    </div>
    <p style="color:var(--muted);font-size:.85rem">Standard blocks: 12–4 AM, 4–8 AM, 8 AM–12 PM, 12–4 PM, 4–8 PM, 8 PM–12 AM. Custom slots allowed; overnight slots are not supported.</p>
    <button class="primary" (click)="add()">Add slot</button>
  </div>
  <div class="card" style="margin-top:1rem"><table><tr><th>Guard</th><th>Slot</th><th>Post</th><th></th></tr>
  <tr *ngFor="let s of list()"><td>{{s.full_name}} ({{s.employee_number}})</td><td>{{s.start_time}}–{{s.end_time}}</td><td>{{s.post}}</td><td><button (click)="remove(s)" *ngIf="auth.role==='superuser'">Remove</button></td></tr></table></div>`,
})
export class GuardRosterComponent implements OnInit {
  api = inject(ApiService); auth = inject(AuthService); period = inject(PeriodService);
  guards = signal<any[]>([]); slots = signal<any[]>([]); list = signal<any[]>([]);
  f: any = { employeeId: '', startTime: '08:00', endTime: '12:00', post: '' };
  async ngOnInit() {
    const emps: any = await this.api.get('/api/employees');
    this.guards.set(emps.filter((e: any) => e.attendance_type === 'guard'));
    this.slots.set(await this.api.get('/api/guard-roster/standard-slots'));
    await this.load();
  }
  async load() { this.list.set(await this.api.get(`/api/guard-roster?date=${this.period.date()}`)); }
  async add() {
    const slot = this.slots().find((s: any) => s.start === this.f.startTime);
    await this.api.post('/api/guard-roster', { employeeId: this.f.employeeId, date: this.period.date(), startTime: this.f.startTime, endTime: slot ? slot.end : this.f.endTime, post: this.f.post });
    await this.load();
  }
  async remove(s: any) { await this.api.del(`/api/guard-roster/${s.id}`); await this.load(); }
}
