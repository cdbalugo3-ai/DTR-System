import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService } from '../core/auth.service';
import * as QRCode from 'qrcode';
import { ScanTerminalComponent } from './scan-terminal.component';
@Component({
  selector: 'app-qr', standalone: true, imports: [CommonModule, FormsModule, ScanTerminalComponent],
  template: `
  <div class="page-head">
    <h1 style="margin:0">QR Attendance</h1>
    <div class="actions" *ngIf="auth.role==='superuser'">
      <button class="primary" (click)="scanOpen.set(true)">Scan QR</button>
      <button (click)="bulk()">Create QR for everyone without one</button>
    </div>
  </div>
  <div class="card no-print">
    <input [(ngModel)]="q" placeholder="Filter employees" (input)="load()" style="max-width:420px;display:block;margin:0 auto">
    <div style="display:flex;gap:.5rem;justify-content:center;align-items:end;margin-top:.5rem;flex-wrap:wrap">
      <span><label>Per page (print)</label><input type="number" [(ngModel)]="perPage" style="max-width:120px"></span>
      <button (click)="printAll()">Print selected (A4)</button>
    </div>
  </div>
  <div class="card" style="margin-top:1rem">
    <table><tr><th></th><th>Employee</th><th>Department</th><th>QR</th><th>Actions</th></tr>
    <tr *ngFor="let e of list()"><td><input type="checkbox" [(ngModel)]="e._sel"></td><td>{{e.full_name}} ({{e.employee_number}})</td><td>{{e.department_name}}</td>
    <td><span class="badge green" *ngIf="e.qr_id">Created</span><span class="badge red" *ngIf="!e.qr_id">None</span></td>
    <td><button (click)="create(e)" *ngIf="auth.role==='superuser'">Create QR</button> <button (click)="view(e)" *ngIf="e.qr_id">View / Print</button> <button (click)="regen(e)" *ngIf="auth.role==='superuser' && e.qr_id">Regenerate</button> <button (click)="revoke(e)" *ngIf="auth.role==='superuser' && e.qr_id">Revoke</button></td></tr></table>
  </div>
  <div class="card" style="margin-top:1rem" *ngIf="scans()">
    <h3 style="margin-top:0;text-align:center">Live scan monitoring</h3>
    <div style="text-align:center"><button class="no-print" (click)="loadScans()">Refresh</button></div>
    <table><tr><th>Time</th><th>Employee</th><th>Status</th><th>Reason</th></tr>
    <tr *ngFor="let s of scans()"><td>{{s.occurred_at | date:'short'}}</td><td>{{s.full_name || '—'}}</td><td>{{s.status}}</td><td>{{s.reason || ''}}</td></tr></table>
  </div>

  <!-- View / Generate QR — pop-up modal (no longer a card on the page). -->
  <div class="modal-backdrop" *ngIf="viewQr()" (click)="viewQr.set(null)">
    <div class="modal" (click)="$event.stopPropagation()">
      <div class="modal-head"><h3>Employee QR</h3><button class="close" (click)="viewQr.set(null)">×</button></div>
      <div class="qr-sheet" style="margin-top:1rem">
        <div class="qr-card"><div class="qr-head">SAINT MICHAEL COLLEGE OF HINDANG<br>SMCHLI</div>
        <img [src]="viewQr().dataUrl" alt="Employee QR code">
        <div class="qr-details">{{viewQr().employee.full_name}}<br>{{viewQr().employee.employee_number}}<br>SMC DTR SYSTEM</div></div>
      </div>
      <div class="no-print" style="display:flex;gap:.5rem;justify-content:center;margin-top:1rem;flex-wrap:wrap">
        <button class="primary" (click)="window.print()">Print this QR</button>
        <button (click)="regen(viewQr().employeeRow); viewQr.set(null)" *ngIf="auth.role==='superuser'">Regenerate</button>
        <button (click)="revoke(viewQr().employeeRow); viewQr.set(null)" *ngIf="auth.role==='superuser'">Revoke</button>
        <button (click)="viewQr.set(null)">Close</button>
      </div>
    </div>
  </div>

  <!-- Scan QR — pop-up modal with the full scan terminal inside. -->
  <div class="modal-backdrop" *ngIf="scanOpen()" (click)="scanOpen.set(false)">
    <div class="modal lg" (click)="$event.stopPropagation()">
      <div class="modal-head"><h3>Scan QR</h3><button class="close" (click)="scanOpen.set(false)">×</button></div>
      <app-scan [embedded]="true"></app-scan>
    </div>
  </div>`,
})
export class QrAttendanceComponent implements OnInit {
  api = inject(ApiService); auth = inject(AuthService);
  list = signal<any[]>([]); q = ''; perPage = 10; scans = signal<any[] | null>(null); viewQr = signal<any>(null);
  scanOpen = signal(false);
  window = window;
  async ngOnInit() { await this.load(); await this.loadScans(); }
  async load() { const r: any = await this.api.get(`/api/qr?q=${encodeURIComponent(this.q)}`); this.list.set(r); }
  async loadScans() { this.scans.set(await this.api.get('/api/scans')); }
  async create(e: any) { await this.api.post(`/api/qr/create/${e.employee_id}`); await this.load(); await this.view(e); }
  async bulk() { const r: any = await this.api.post('/api/qr/create-bulk'); alert(`Created ${r.created} QR codes.`); await this.load(); }
  async view(e: any) {
    const r: any = await this.api.get(`/api/qr/view/${e.employee_id}`);
    const dataUrl = await QRCode.toDataURL(r.payload, { width: 520, margin: 1 });
    this.viewQr.set({ ...r, dataUrl, employeeRow: e });
  }
  async regen(e: any) { if (!e || !confirm('Regenerating invalidates the old QR. Continue?')) return; await this.api.post(`/api/qr/regenerate/${e.employee_id}`); await this.load(); }
  async revoke(e: any) { if (!e || !confirm('Revoke this QR? It will stop working.')) return; await this.api.post(`/api/qr/revoke/${e.employee_id}`); await this.load(); }
  printAll() { window.print(); }
}
