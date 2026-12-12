import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService } from '../core/auth.service';
@Component({
  selector: 'app-departments', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <div class="page-head"><h1 style="margin:0">Departments</h1><p style="margin:0;color:var(--muted)">Departments are used in the Add Employee form as a dropdown.</p></div>
  <div class="card" *ngIf="auth.role==='superuser'">
    <label>New department</label>
    <div style="display:flex;gap:.5rem"><input [(ngModel)]="name" placeholder="e.g. IT Department"><button class="primary" (click)="add()">Add</button></div>
    <p *ngIf="err()" style="color:var(--red)">{{err()}}</p>
  </div>
  <div class="card" style="margin-top:1rem">
    <table><tr><th>Department</th><th>Employees</th><th></th></tr>
    <tr *ngFor="let d of depts()">
      <td>
        <span *ngIf="editingId()!==d.id">{{d.name}}</span>
        <input *ngIf="editingId()===d.id" [(ngModel)]="editName" style="max-width:260px">
      </td>
      <td>{{counts()[d.id] ?? 0}}</td>
      <td style="text-align:right">
        <ng-container *ngIf="auth.role==='superuser'">
        <button *ngIf="editingId()!==d.id" (click)="startEdit(d)">Rename</button>
        <button *ngIf="editingId()===d.id" class="primary" (click)="saveEdit(d)">Save</button>
        <button *ngIf="editingId()===d.id" (click)="editingId.set(null)">Cancel</button>
        <button class="danger" style="color:var(--red)" (click)="remove(d)">Delete</button>
        </ng-container>
      </td>
    </tr></table>
    <p *ngIf="!depts().length" style="color:var(--muted);text-align:center">No departments yet. Add one above — it will appear in the Add Employee dropdown.</p>
  </div>`,
})
export class DepartmentsComponent implements OnInit {
  api = inject(ApiService); auth = inject(AuthService);
  depts = signal<any[]>([]); counts = signal<Record<string, number>>({});
  name = ''; err = signal(''); editingId = signal<string | null>(null); editName = '';
  async ngOnInit() { await this.load(); }
  async load() {
    this.depts.set(await this.api.get('/api/departments'));
    const emps: any[] = await this.api.get('/api/employees');
    const c: Record<string, number> = {};
    for (const e of emps) if (e.department_id) c[e.department_id] = (c[e.department_id] ?? 0) + 1;
    this.counts.set(c);
  }
  async add() {
    this.err.set('');
    try { await this.api.post('/api/departments', { name: this.name }); this.name = ''; await this.load(); }
    catch (e: any) { this.err.set(e.error?.error || 'Could not add department.'); }
  }
  startEdit(d: any) { this.editingId.set(d.id); this.editName = d.name; }
  async saveEdit(d: any) {
    try { await this.api.patch(`/api/departments/${d.id}`, { name: this.editName }); this.editingId.set(null); await this.load(); }
    catch (e: any) { this.err.set(e.error?.error || 'Could not rename department.'); }
  }
  async remove(d: any) {
    const n = this.counts()[d.id] ?? 0;
    if (!confirm(`Delete ${d.name}?${n ? ` ${n} employee(s) will keep their records but lose this department.` : ''}`)) return;
    await this.api.del(`/api/departments/${d.id}`); await this.load();
  }
}
