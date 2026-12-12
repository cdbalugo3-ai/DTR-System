import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/auth.service';
@Component({
  selector: 'app-users', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <div class="page-head"><h1 style="margin:0">Users</h1><p style="margin:0;color:var(--muted)">Superuser only. The Superuser account itself cannot be created or demoted here.</p></div>
  <div class="card"><h3 style="margin-top:0">Create user</h3>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
      <div><label>Username</label><input [(ngModel)]="u.username" placeholder="e.g. jdelacruz"></div>
      <div><label>Full name</label><input [(ngModel)]="u.fullName"></div>
      <div><label>Role</label><select [(ngModel)]="u.role">
        <option value="admin">Admin — employees, DTR, logs, reports</option>
        <option value="guard">Guard — scan terminal only (checks in first)</option>
        <option value="user">User — no system access, account for QR only</option>
      </select></div>
      <div><label>Employee number (Guard / User)</label>
        <select [(ngModel)]="u.employeeNumber"><option value="">— select employee —</option>
        <option *ngFor="let e of employees()" [value]="e.employee_number">{{e.employee_number}} — {{e.full_name}}</option></select>
      </div>
      <div><label>Password (8+ characters)</label><input [(ngModel)]="u.password" type="password"></div>
    </div>
    <p style="color:var(--muted);font-size:.85rem">Admin: view logs and records, create and delete employees, departments view-only. Guard: scans employees at the terminal, after scanning their own QR to check in as the on-duty guard, plus the logbook. User: no system access — the account exists so the employee has an account and a QR code.</p>
    <p *ngIf="err()" style="color:var(--red)">{{err()}}</p>
    <button class="primary" (click)="createUser()">Create account</button>
  </div>
  <div class="card" style="margin-top:1rem">
    <h3 style="margin-top:0">Employees without an account yet</h3>
    <p style="color:var(--muted);font-size:.85rem">Every employee should have an account (for their QR). Click one to fill in the form above, then set a password and create it.</p>
    <p *ngFor="let e of missingAccounts()"><button (click)="prefill(e)">{{e.employee_number}} — {{e.full_name}}</button></p>
    <p *ngIf="!missingAccounts().length" style="color:var(--muted)">Every employee already has an account.</p>
  </div>
  <div class="card" style="margin-top:1rem">
    <table><tr><th>Username</th><th>Name</th><th>Role</th><th>Employee</th><th>Active</th><th></th></tr>
    <tr *ngFor="let x of users()"><td>{{x.username}}</td><td>{{x.full_name}}</td><td>{{x.role}}</td><td>{{x.employee_number || '—'}}</td><td>{{x.active ? 'Yes' : 'No'}}</td>
    <td style="text-align:right;white-space:nowrap">
      <select *ngIf="x.role!=='superuser'" [ngModel]="x.role" (ngModelChange)="changeRole(x, $event)" style="width:auto;display:inline-block"><option value="admin">Admin</option><option value="guard">Guard</option><option value="user">User</option></select>
      <button (click)="toggle(x)">{{x.active ? 'Deactivate' : 'Activate'}}</button>
      <button (click)="resetPw(x)">Reset password</button>
    </td></tr></table>
  </div>`,
})
export class UsersComponent implements OnInit {
  api = inject(ApiService);
  users = signal<any[]>([]); employees = signal<any[]>([]);
  u: any = { username: '', fullName: '', employeeNumber: '', password: '', role: 'admin' };
  err = signal('');
  async ngOnInit() { await this.load(); }
  async load() {
    this.users.set(await this.api.get('/api/auth/users'));
    this.employees.set(await this.api.get('/api/employees'));
  }
  // Employees with no linked user account yet.
  missingAccounts() {
    const linked = new Set(this.users().map((u: any) => u.employee_number).filter(Boolean));
    return this.employees().filter((e: any) => e.active && !linked.has(e.employee_number));
  }
  prefill(e: any) { this.u = { username: e.employee_number, fullName: e.full_name, employeeNumber: e.employee_number, password: '', role: 'user' }; }
  async createUser() {
    this.err.set('');
    try { await this.api.post('/api/auth/users', this.u); this.u = { username: '', fullName: '', employeeNumber: '', password: '', role: 'admin' }; await this.load(); }
    catch (e: any) { this.err.set(e.error?.error || 'Could not create account.'); }
  }
  async toggle(x: any) { await this.api.patch(`/api/auth/users/${x.id}`, { active: !x.active }); await this.load(); }
  async changeRole(x: any, role: string) {
    try { await this.api.patch(`/api/auth/users/${x.id}`, { role }); await this.load(); }
    catch (e: any) { alert(e.error?.error || 'Could not change role.'); await this.load(); }
  }
  async resetPw(x: any) { const p = prompt(`New password for ${x.username} (8+ characters)`); if (p) { await this.api.patch(`/api/auth/users/${x.id}`, { password: p }); alert('Password reset.'); } }
}
