import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/auth.service';
@Component({
  selector: 'app-settings', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <h1>Settings</h1>
  <div class="card"><h3 style="margin-top:0">Working hours (Superuser)</h3>
    <p style="color:var(--muted);font-size:.85rem">These times decide late marks, out-of-window marks and the after-cutoff rules. Change them here — no code change needed.</p>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
      <div><label>Regular — AM In</label><input [(ngModel)]="ws.regular.amStart" placeholder="08:00"></div>
      <div><label>Regular — AM Out</label><input [(ngModel)]="ws.regular.amEnd" placeholder="12:00"></div>
      <div><label>Regular — PM In</label><input [(ngModel)]="ws.regular.pmStart" placeholder="13:00"></div>
      <div><label>Regular — PM Out</label><input [(ngModel)]="ws.regular.pmEnd" placeholder="17:00"></div>
      <div><label>High School — AM In</label><input [(ngModel)]="ws.hs.amStart" placeholder="07:00"></div>
      <div><label>High School — AM Out</label><input [(ngModel)]="ws.hs.amEnd" placeholder="12:00"></div>
      <div><label>High School — PM In</label><input [(ngModel)]="ws.hs.pmStart" placeholder="13:00"></div>
      <div><label>High School — PM Out</label><input [(ngModel)]="ws.hs.pmEnd" placeholder="17:00"></div>
    </div>
    <button class="primary" (click)="saveWs()">Save working hours</button> <span>{{wsMsg()}}</span>
  </div>
  <div class="card" style="margin-top:1rem"><h3 style="margin-top:0">Scan terminal</h3>
    <label>Confirmation screen — seconds shown after a scan (default 3)</label>
    <input type="number" [(ngModel)]="confirmSecs" min="1" max="30" style="max-width:120px">
    <button class="primary" (click)="saveConfirmSecs()">Save</button> <span>{{confirmMsg()}}</span>
  </div>
  <p style="color:var(--muted);text-align:center">User accounts live under <b>Users</b> in the sidebar, departments under <b>Departments</b>.</p>
  <div class="card" style="margin-top:1rem"><h3 style="margin-top:0">Holidays</h3>
    <input type="date" [(ngModel)]="hol.date" style="max-width:200px"><input [(ngModel)]="hol.name" placeholder="Holiday name"><button (click)="addHoliday()">Add holiday</button>
    <p *ngFor="let h of holidays()">{{h.date}} — {{h.name}}</p></div>
  <div class="card" style="margin-top:1rem"><h3 style="margin-top:0">Scanning terminals</h3>
    <input [(ngModel)]="term.name" placeholder="Terminal name"><input [(ngModel)]="term.location" placeholder="Location"><button (click)="addTerminal()">Register terminal</button>
    <p *ngFor="let t of terminals()">{{t.name}} — {{t.location}} ({{t.status}})</p></div>
  <div class="card" style="margin-top:1rem"><h3 style="margin-top:0">Password reset requests</h3>
    <p *ngFor="let r of resets()">{{r.created_at | date:'short'}} — {{r.identifier}} ({{r.status}})</p></div>
  <div class="card" style="margin-top:1rem"><h3 style="margin-top:0">Change my password</h3>
    <input [(ngModel)]="pw.currentPassword" type="password" placeholder="Current password">
    <input [(ngModel)]="pw.newPassword" type="password" placeholder="New password (8+ characters)">
    <button class="primary" (click)="changePw()">Change password</button><p>{{pwMsg()}}</p></div>`,
})
export class SettingsComponent implements OnInit {
  api = inject(ApiService);
  holidays = signal<any[]>([]); terminals = signal<any[]>([]); resets = signal<any[]>([]);
  hol: any = { date: '', name: '' }; term: any = { name: '', location: '' };
  ws: any = { regular: { amStart: '08:00', amEnd: '12:00', pmStart: '13:00', pmEnd: '17:00' }, hs: { amStart: '07:00', amEnd: '12:00', pmStart: '13:00', pmEnd: '17:00' } };
  wsMsg = signal(''); confirmSecs = 3; confirmMsg = signal('');
  pw: any = { currentPassword: '', newPassword: '' }; pwMsg = signal('');
  async ngOnInit() { await this.load(); }
  async load() {
    const s: any = await this.api.get('/api/settings');
    if (s?.work_schedules) this.ws = s.work_schedules;
    if (s?.scan_confirmation_seconds) this.confirmSecs = Number(s.scan_confirmation_seconds) || 3;
    this.holidays.set(await this.api.get('/api/holidays'));
    this.terminals.set(await this.api.get('/api/terminals'));
    this.resets.set(await this.api.get('/api/reset-requests'));
  }
  async addHoliday() { await this.api.post('/api/holidays', this.hol); await this.load(); }
  async addTerminal() { await this.api.post('/api/terminals', this.term); await this.load(); }
  async saveWs() { try { await this.api.put('/api/settings/work_schedules', { value: this.ws }); this.wsMsg.set('Working hours saved — they apply to new scans immediately.'); } catch (e: any) { this.wsMsg.set(e.error?.error || 'Could not save. Use HH:MM, e.g. 08:00.'); } }
  async saveConfirmSecs() { try { await this.api.put('/api/settings/scan_confirmation_seconds', { value: this.confirmSecs }); this.confirmMsg.set('Saved.'); } catch { this.confirmMsg.set('Could not save.'); } }
  async changePw() { try { await this.api.post('/api/auth/change-password', this.pw); this.pwMsg.set('Password changed.'); } catch (e: any) { this.pwMsg.set(e.error?.error || 'Could not change password.'); } }
}
