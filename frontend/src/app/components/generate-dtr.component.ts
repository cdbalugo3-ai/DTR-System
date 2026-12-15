import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, apiUrl } from '../core/auth.service';
import { PeriodService } from '../core/period.service';
@Component({
  selector: 'app-dtr', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <h1 class="no-print">Generate DTR</h1>
  <div class="card no-print">
    <div style="display:flex;gap:1rem;flex-wrap:wrap">
      <div><label>Year</label><input type="number" [(ngModel)]="year" style="max-width:110px"></div>
      <div><label>Month</label><input type="number" [(ngModel)]="month" min="1" max="12" style="max-width:80px"></div>
    </div>
    <h3>All Employees</h3>
    <button class="primary" (click)="all()">Create DTR</button>
    <button (click)="summary()">Generate Summary</button>
    <a [href]="apiUrl('/api/dtr/summary.csv?year='+year+'&month='+month)"><button>Export Summary CSV</button></a>
    <h3>Individual Employee</h3>
    <select [(ngModel)]="oneId"><option *ngFor="let e of employees()" [value]="e.id">{{e.full_name}}</option></select>
    <button class="primary" (click)="one()">Create DTR</button>
    <a *ngIf="oneId" [href]="apiUrl('/api/dtr/employee/'+oneId+'.csv?year='+year+'&month='+month)"><button>Export CSV</button></a>
    <h3>Bulk Create</h3>
    <div *ngFor="let e of employees()"><label style="display:flex;gap:.4rem"><input type="checkbox" [(ngModel)]="e._sel" style="width:auto"> {{e.full_name}}</label></div>
    <button class="primary" (click)="bulk()">Generate selected sheets</button>
    <button (click)="print()" *ngIf="sheets().length">Print / Save as PDF</button>
  </div>
  <div *ngIf="summaryRows()" class="card" style="margin-top:1rem">
    <h3 style="margin-top:0">Summary (quincena) — {{year}}-{{month}}</h3>
    <table><tr><th>Employee</th><th>Department</th><th>Present</th><th>Absent</th><th>Total hours</th></tr>
    <tr *ngFor="let r of summaryRows()"><td>{{r.full_name}} ({{r.employee_number}})</td><td>{{r.department}}</td><td>{{r.presentDays}}</td><td>{{r.absentDays}}</td><td>{{r.totalHours}}</td></tr></table>
  </div>
  <div *ngFor="let s of sheets()" class="dtr-sheet">
    <div style="text-align:center"><img src="assets/smc-logo.png" alt="SMC logo" style="height:84px"><br><strong>SAINT MICHAEL COLLEGE OF HINDANG, LEYTE, INC.</strong><br><strong>DAILY TIME RECORD</strong></div>
    <p>Name: <strong>{{s.employee.full_name}}</strong> &nbsp; Department/Office: {{s.employee.department_name}} &nbsp; Month: {{s.year}}-{{s.month | number:'2.0'}}</p>
    <div *ngIf="s.kind==='part-time-log'">
      <h3 style="text-align:center">Part-Time Log</h3>
      <table><tr><th>Date</th><th>Time In</th><th>Time Out</th><th>Duration</th><th>Note / Class</th></tr>
      <tr *ngFor="let r of s.rows"><td>{{r.date}}</td><td>{{r.timeIn}}</td><td>{{r.timeOut}}</td><td>{{r.duration}}</td><td>{{r.note}}</td></tr></table>
      <p>Total: {{s.totalHours}}</p>
    </div>
    <div *ngIf="s.kind==='day-grid'">
      <table><tr><th>Day</th><th>AM Time In</th><th>AM Time Out</th><th>PM Time In</th><th>PM Time Out</th><th>Undertime / Remarks</th></tr>
      <tr *ngFor="let r of s.rows"><td>{{r.day}}</td>
      <td [class.out-window-light]="r.amInOutOfWindow">{{r.amIn}}<span class="late-dot" *ngIf="r.amInLate"> ●</span></td>
      <td [class.out-window-light]="r.amOutOutOfWindow">{{r.amOut}}</td>
      <td [class.out-window-light]="r.pmInOutOfWindow">{{r.pmIn}}<span class="late-dot" *ngIf="r.pmInLate"> ●</span></td>
      <td [class.out-window-light]="r.pmOutOutOfWindow">{{r.pmOut}}</td><td>{{r.remarks}}{{r.dutySlot ? ' · Duty: ' + r.dutySlot : ''}}</td></tr></table>
      <p>Total days present: {{s.presentDays}} &nbsp; Total working hours (credited, max 8/day): {{s.totalHours}}<span *ngIf="s.actualHours && s.actualHours !== s.totalHours"> &nbsp; Actual: {{s.actualHours}}</span></p>
    </div>
    <p>I certify on my honor that the above is a true and correct report of the hours of work performed, record of which was made daily at the time of arrival and departure from office.</p>
    <p style="display:flex;justify-content:space-between"><span>____________________<br>Employee Signature</span><span>____________________<br>Verified by</span><span>____________________<br>Authorized Signature</span></p>
  </div>`,
})
export class GenerateDtrComponent implements OnInit {
  api = inject(ApiService); apiUrl = apiUrl; period = inject(PeriodService);
  year = new Date().getFullYear(); month = new Date().getMonth() + 1;
  employees = signal<any[]>([]); oneId = ''; sheets = signal<any[]>([]); summaryRows = signal<any[] | null>(null);
  async ngOnInit() { this.employees.set(await this.api.get('/api/employees')); this.oneId = this.employees()[0]?.id || ''; this.year = this.period.year(); this.month = this.period.month(); }
  async all() { this.summaryRows.set(null); this.sheets.set(await this.api.get(`/api/dtr/all?year=${this.year}&month=${this.month}`)); }
  async one() { this.summaryRows.set(null); this.sheets.set([await this.api.get(`/api/dtr/employee/${this.oneId}?year=${this.year}&month=${this.month}`)]); }
  async bulk() { const ids = this.employees().filter((e: any) => e._sel).map((e: any) => e.id); this.sheets.set(await this.api.post('/api/dtr/bulk', { employeeIds: ids, year: this.year, month: this.month })); }
  async summary() { this.sheets.set([]); this.summaryRows.set(await this.api.get(`/api/dtr/summary?year=${this.year}&month=${this.month}`)); }
  print() { window.print(); }
}
