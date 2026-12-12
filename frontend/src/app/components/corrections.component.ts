import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService } from '../core/auth.service';
@Component({
  selector: 'app-corrections', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <h1>Correction Requests</h1>
  <div class="card">
    <h3 style="margin-top:0">Record a correction request</h3>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
      <div><label>Employee</label><select [(ngModel)]="f.employeeId"><option *ngFor="let e of employees()" [value]="e.id">{{e.full_name}}</option></select></div>
      <div><label>Date</label><input type="date" [(ngModel)]="f.date"></div>
      <div><label>Requested correction</label><input [(ngModel)]="f.requestedCorrection" placeholder="Forgotten Time In"></div>
      <div><label>Reason</label><input [(ngModel)]="f.reason"></div>
    </div>
    <button class="primary" (click)="add()">Submit request</button>
  </div>
  <div class="card" style="margin-top:1rem">
    <select [(ngModel)]="status" (change)="load()"><option value="">All</option><option>pending</option><option>approved</option><option>rejected</option></select>
    <table><tr><th>Employee</th><th>Date</th><th>Correction</th><th>Reason</th><th>Status</th><th>Action</th></tr>
    <tr *ngFor="let c of list()"><td>{{c.full_name}}</td><td>{{c.date}}</td><td>{{c.requested_correction}}</td><td>{{c.reason}}</td><td>{{c.status}}</td>
    <td *ngIf="auth.role==='superuser' && c.status==='pending'"><button (click)="review(c,'approved')">Approve</button> <button (click)="review(c,'rejected')">Reject</button></td><td *ngIf="auth.role!=='superuser' || c.status!=='pending'">{{c.remarks || ''}}</td></tr></table>
    <p *ngIf="auth.role!=='superuser'" style="color:var(--muted)">Only the Superuser approves or rejects correction requests.</p>
  </div>`,
})
export class CorrectionsComponent implements OnInit {
  api = inject(ApiService); auth = inject(AuthService);
  list = signal<any[]>([]); employees = signal<any[]>([]); status = '';
  f: any = { employeeId: '', date: '', requestedCorrection: '', reason: '' };
  async ngOnInit() { this.employees.set(await this.api.get('/api/employees')); this.f.employeeId = this.employees()[0]?.id || ''; await this.load(); }
  async load() { this.list.set(await this.api.get(`/api/corrections${this.status ? '?status=' + this.status : ''}`)); }
  async add() { await this.api.post('/api/corrections', this.f); await this.load(); }
  async review(c: any, status: string) { const remarks = prompt('Remarks (optional)', '') || ''; await this.api.post(`/api/corrections/${c.id}/review`, { status, remarks }); await this.load(); }
}
