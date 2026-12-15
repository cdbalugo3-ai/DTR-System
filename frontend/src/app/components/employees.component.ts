import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService, apiUrl } from '../core/auth.service';
@Component({
  selector: 'app-employees', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <div class="page-head">
    <h1 style="margin:0">Employees</h1>
    <div class="actions"><button class="primary" (click)="openAdd()">+ Add Employee</button></div>
  </div>
  <div class="card">
    <input [(ngModel)]="q" placeholder="Search employees" (input)="load()" style="max-width:420px;display:block;margin:0 auto">
    <table style="margin-top:.5rem"><tr><th>Number</th><th>Name</th><th>Department</th><th>Position</th><th>Status</th><th>Type</th><th>Schedule</th><th>Actions</th></tr>
    <tr *ngFor="let e of list()"><td>{{e.employee_number}}</td><td>{{e.full_name}}</td><td>{{e.department_name}}</td><td>{{e.position}}</td>
    <td>{{e.employment_status}} <span class="badge red" *ngIf="!e.active">Inactive</span></td><td>{{e.attendance_type}}</td><td>{{e.work_schedule === 'hs' ? 'HS 7–12 / 1–5' : '8–12 / 1–5'}}</td>
    <td><span class="menu">
      <button class="menu-btn" (click)="toggleMenu(e.id); $event.stopPropagation()" aria-label="Actions">⋮</button>
      <span class="menu-pop" *ngIf="menuId()===e.id">
        <button (click)="openEdit(e)" *ngIf="auth.role==='superuser'">Edit</button>
        <button class="danger" (click)="remove(e)">Delete</button>
        <button class="danger" (click)="deactivate(e)" *ngIf="auth.role==='superuser' && e.active">Deactivate</button>
        <button (click)="reactivate(e)" *ngIf="!e.active">Reactivate</button>
      </span>
    </span></td></tr></table>
  </div>

  <!-- Add / Edit employee — pop-up modal with Individual / Bulk tabs. -->
  <div class="modal-backdrop" *ngIf="modalOpen()" (click)="closeModal()">
    <div class="modal lg" (click)="$event.stopPropagation()">
      <div class="modal-head"><h3>{{editing() ? 'Edit employee' : 'Add employee'}}</h3><button class="close" (click)="closeModal()">×</button></div>
      <div class="tabs" *ngIf="!editing()">
        <button [class.active]="tab()==='individual'" (click)="tab.set('individual')">Individual</button>
        <button [class.active]="tab()==='bulk'" (click)="tab.set('bulk')">Bulk upload (CSV)</button>
      </div>
      <div *ngIf="tab()==='individual' || editing()">
        <div *ngIf="editing()" style="text-align:center;margin-bottom:.5rem">
          <img *ngIf="photoPreview() || editing().photo_data" [src]="photoPreview() || editing().photo_data" alt="Employee photo" style="width:110px;height:110px;object-fit:cover;border-radius:50%;border:3px solid var(--maroon)">
          <div><label>Employee photo</label><input type="file" accept="image/*" (change)="pickPhoto($event)"></div>
          <p *ngIf="photoMsg()" style="color:var(--muted);font-size:.85rem">{{photoMsg()}}</p>
        </div>
        <p *ngIf="!editing()" style="color:var(--muted);font-size:.85rem">Save the employee first — then open Edit to add their photo for the scan confirmation screen.</p>
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
          <div><label>Employee number</label><input [(ngModel)]="f.employeeNumber" [disabled]="!!editing()"></div>
          <div><label>Full name</label><input [(ngModel)]="f.fullName"></div>
          <div><label>Department</label><select [(ngModel)]="f.department"><option value="">— No department —</option><option *ngFor="let d of depts()" [value]="d.name">{{d.name}}</option></select></div>
          <div><label>Position</label><input [(ngModel)]="f.position"></div>
          <div><label>Employment status</label><select [(ngModel)]="f.employmentStatus" (change)="syncFromStatus()"><option>Regular</option><option>Part-time</option><option>Contractual</option><option>Probationary</option></select></div>
          <div><label>Attendance type</label><select [(ngModel)]="f.attendanceType" (change)="syncFromType()"><option value="regular">Regular</option><option value="part-time">Part-time</option><option value="guard">Guard</option></select></div>
          <div><label>Work schedule (Regular only)</label><select [(ngModel)]="f.workSchedule"><option value="regular">Regular — 8–12 / 1–5</option><option value="hs">High School — 7–12 / 1–5</option></select></div>
        </div>
        <p *ngIf="err()" style="color:var(--red)">{{err()}}</p>
        <div style="display:flex;gap:.5rem;justify-content:center;margin-top:1rem">
          <button class="primary" (click)="save()">{{editing() ? 'Save changes' : 'Add employee'}}</button>
          <button (click)="closeModal()">Cancel</button>
        </div>
      </div>
      <div *ngIf="tab()==='bulk' && !editing()">
        <p style="color:var(--muted)">Upload many employees at once from a CSV file.</p>
        <button (click)="downloadTemplate()">Download CSV template</button>
        <label style="margin-top:1rem">CSV</label>
        <textarea [(ngModel)]="csv" rows="6" placeholder="Paste CSV here, or download the template"></textarea>
        <div style="display:flex;gap:.5rem;justify-content:center;margin-top:.5rem"><button (click)="uploadCsv(true)">Preview</button><button class="primary" (click)="uploadCsv(false)">Import</button></div>
        <div *ngIf="csvResult()"><p>Imported {{csvResult().imported}} · Failed {{csvResult().failed}}</p>
        <p *ngFor="let r of csvResult().results" [style.color]="r.ok ? 'inherit' : 'var(--red)'">{{r.employeeNumber}} — {{r.fullName}}: {{r.ok ? 'OK' : r.error}}</p></div>
      </div>
    </div>
  </div>`,
})
export class EmployeesComponent implements OnInit {
  api = inject(ApiService); apiUrl = apiUrl; auth = inject(AuthService);
  list = signal<any[]>([]); depts = signal<any[]>([]); q = ''; err = signal(''); csv = ''; csvResult = signal<any>(null);
  photoPreview = signal(''); photoMsg = signal('');
  modalOpen = signal(false); tab = signal<'individual' | 'bulk'>('individual');
  editing = signal<any>(null); menuId = signal<string | null>(null);
  f: any = { employeeNumber: '', fullName: '', department: '', position: '', employmentStatus: 'Regular', attendanceType: 'regular', workSchedule: 'regular' };
  async ngOnInit() { this.depts.set(await this.api.get('/api/departments')); await this.load(); }
  async load() { const r: any = await this.api.get('/api/employees'); this.list.set(r.filter((e: any) => !this.q || (e.full_name + e.employee_number).toLowerCase().includes(this.q.toLowerCase()))); }
  syncFromStatus() { if (this.f.employmentStatus === 'Part-time' && this.f.attendanceType !== 'guard') this.f.attendanceType = 'part-time'; if (this.f.employmentStatus === 'Regular' && this.f.attendanceType === 'part-time') this.f.attendanceType = 'regular'; }
  syncFromType() { if (this.f.attendanceType === 'part-time') this.f.employmentStatus = 'Part-time'; if (this.f.attendanceType === 'regular' && this.f.employmentStatus === 'Part-time') this.f.employmentStatus = 'Regular'; }
  openAdd() { this.editing.set(null); this.tab.set('individual'); this.err.set(''); this.csvResult.set(null); this.f = { employeeNumber: '', fullName: '', department: '', position: '', employmentStatus: 'Regular', attendanceType: 'regular', workSchedule: 'regular' }; this.modalOpen.set(true); }
  pickPhoto(ev: any) {
    const file = ev.target.files?.[0]; if (!file) return;
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, 256 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const dataUrl = c.toDataURL('image/jpeg', 0.8);
      this.photoPreview.set(dataUrl);
      this.api.post(`/api/employees/${this.editing().id}/photo`, { photoData: dataUrl })
        .then(() => { this.photoMsg.set('Photo saved.'); this.load(); })
        .catch((e: any) => this.photoMsg.set(e.error?.error || 'Could not save photo.'));
    };
    img.src = url;
  }
  openEdit(e: any) { this.menuId.set(null); this.editing.set(e); this.photoPreview.set(''); this.photoMsg.set(''); this.err.set(''); this.f = { employeeNumber: e.employee_number, fullName: e.full_name, department: e.department_name || '', position: e.position || '', employmentStatus: e.employment_status, attendanceType: e.attendance_type, workSchedule: e.work_schedule || 'regular' }; this.modalOpen.set(true); }
  closeModal() { this.modalOpen.set(false); this.editing.set(null); }
  toggleMenu(id: string) { this.menuId.set(this.menuId() === id ? null : id); }
  async save() {
    this.err.set('');
    try {
      if (this.editing()) await this.api.patch(`/api/employees/${this.editing().id}`, this.f);
      else await this.api.post('/api/employees', this.f);
      this.closeModal(); await this.load();
    } catch (e: any) { this.err.set(e.error?.error || 'Could not save employee.'); }
  }
  async remove(e: any) { this.menuId.set(null); if (!confirm(`Delete ${e.full_name} (${e.employee_number})? This permanently removes their attendance records, QR code and roster entries.`)) return; await this.api.del(`/api/employees/${e.id}`); await this.load(); }
  async deactivate(e: any) { this.menuId.set(null); if (!confirm(`Deactivate ${e.full_name}?`)) return; await this.api.post(`/api/employees/${e.id}/deactivate`); await this.load(); }
  async reactivate(e: any) { this.menuId.set(null); await this.api.patch(`/api/employees/${e.id}`, { active: true }); await this.load(); }
  downloadTemplate() { window.open(apiUrl('/api/employees/template'), '_blank'); }
  async uploadCsv(preview: boolean) { this.csvResult.set(await this.api.post(`/api/employees/csv?preview=${preview ? 1 : 0}`, { csv: this.csv })); if (!preview) await this.load(); }
}
