import { Component, inject, signal, OnInit, OnDestroy, ViewChild, ElementRef, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService } from '../core/auth.service';
import jsQR from 'jsqr';
// Scan terminal kiosk: the whole page is the terminal (100vh). Big centred
// camera, slot buttons inside the viewport, icon-only sign-out at the
// top-right. After a successful scan the scanner is replaced briefly by a
// confirmation screen (photo, name, department, number + what/when was
// recorded), then it returns to scanning on its own.
@Component({
  selector: 'app-scan', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <div class="kiosk" *ngIf="!embedded">
    <header class="kiosk-head">
      <div class="kiosk-brand"><span class="kiosk-logo">SMC</span><div><strong>SMC DTR Attendance Kiosk</strong><span>Main Gate Terminal · Camera Active</span></div></div>
      <div class="kiosk-head-right">
        <span class="kiosk-pill">● On-Duty Guard: {{guardSession()?.guard_name || 'Not checked in'}}</span>
        <button *ngIf="auth.role==='guard' || auth.role==='superuser'" (click)="toggleLogbook()" class="kiosk-pill-btn">▦ Logbook</button>
        <button class="icon-btn" (click)="auth.logout()" title="Sign out" aria-label="Sign out">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
        </button>
      </div>
    </header>
    <div class="kiosk-bigclock">{{now() | date:'h:mm:ss a'}}</div>
    <small style="text-align:center;color:var(--muted)">{{now() | date:'EEEE, MMMM d, y'}} · Philippine Standard Time</small>
    <div *ngIf="auth.role==='guard'" class="kiosk-banner">
      <ng-container *ngIf="!guardSession()">
        <strong>STEP 1 — Scan YOUR OWN QR first</strong>
        <span>Check in as the on-duty guard, then scan employees.</span>
      </ng-container>
      <ng-container *ngIf="guardSession()">
        <strong>On duty: {{guardSession().guard_name}} ({{guardSession().guard_number}})</strong>
        <span>Checked in {{guardSession().started_at | date:'shortTime'}}</span>
        <button (click)="checkout()">End duty</button>
      </ng-container>
    </div>
    <p class="kiosk-instruction">{{auth.role==='guard' && !guardSession() ? 'SCAN YOUR QR TO CHECK IN' : 'PLEASE SCAN YOUR EMPLOYEE QR ID'}}</p>
    <div class="slot-btns kiosk-slots">
      <button [class.active]="slot==='morning_in'" (click)="slot='morning_in'">AM Time In</button>
      <button [class.active]="slot==='morning_out'" (click)="slot='morning_out'">AM Time Out</button>
      <button [class.active]="slot==='afternoon_in'" (click)="slot='afternoon_in'">PM Time In</button>
      <button [class.active]="slot==='afternoon_out'" (click)="slot='afternoon_out'">PM Time Out</button>
    </div>
    <p *ngIf="slotHint()" style="text-align:center;color:var(--muted);font-size:.9rem;margin:.2rem 0">Suggested: {{slotHint()}} — tap another button to override.</p>
    <div class="kiosk-camera">
      <p *ngIf="camError()" style="color:var(--red);text-align:center">{{camError()}}</p>
      <video #video autoplay muted playsinline></video>
      <div class="kiosk-cam-bar">
        <span>Camera: {{cameraLabel() || 'none'}}</span>
        <select *ngIf="devices().length > 1" [(ngModel)]="deviceId" (change)="startCamera()"><option *ngFor="let d of devices()" [value]="d.deviceId">{{d.label || d.deviceId}}</option></select>
        <button (click)="startCamera()">Start camera</button><button (click)="stopCamera()">Stop</button>
      </div>
    </div>
    <div class="kiosk-usb">
      <span><strong>No camera?</strong> Use a USB scanner — it types the code by itself. Or type it:</span>
      <input [(ngModel)]="code" (keyup.enter)="scan()" placeholder="SMCHLI:DTR:...">
      <button class="primary" (click)="scan()">Scan</button>
    </div>
    <div class="kiosk-foot">
      <button (click)="recentOpen.set(true)">Recent scans</button>
      <button (click)="reportOpen.set(true)">Report a problem</button>
    </div>
  </div>

  <!-- Confirmation modal — designed after the reference image. -->
  <div class="confirm-overlay" *ngIf="confirming()">
    <div class="confirm-card">
      <div class="confirm-head"><span class="confirm-check">✓</span><strong>Attendance Scan Confirmed</strong><button class="close" (click)="closeConfirm()">×</button></div>
      <div class="confirm-body">
        <div class="confirm-photo">
          <img *ngIf="confirming().employee?.photo" [src]="confirming().employee.photo" alt="Employee photo">
          <div *ngIf="!confirming().employee?.photo" class="confirm-initials">{{initials(confirming().employee?.fullName)}}</div>
          <span class="qr-verified">✓ QR Verified</span>
        </div>
        <div class="confirm-details">
          <small class="confirm-label">EMPLOYEE DETAILS</small>
          <h2>{{confirming().employee?.fullName}}</h2>
          <p>Employee No: <strong class="maroon-text">{{confirming().employee?.employeeNumber}}</strong></p>
          <p class="muted">{{confirming().employee?.department || '—'}}</p>
          <hr>
          <small class="confirm-label">LOGIN / SCAN DETAILS</small>
          <div class="confirm-boxes">
            <div class="confirm-box"><small>Attendance Type</small><strong>{{confirming().slotLabel}}</strong></div>
            <div class="confirm-box"><small>Time Recorded</small><strong>{{confirming().time | date:'h:mm a'}}</strong></div>
          </div>
          <p class="confirm-terminal"><span class="muted">Terminal &amp; Guard</span><strong>Main Gate · {{guardSession()?.guard_name || auth.user?.fullName || '—'}}</strong></p>
          <button class="primary confirm-done" (click)="closeConfirm()">Done &amp; Ready for Next Scan</button>
          <p class="muted" style="text-align:center;font-size:.8rem;margin:.4rem 0 0">Returns to scanning in {{countdown()}}s</p>
        </div>
      </div>
    </div>
  </div>

  <!-- Logbook — date dropdown, per-day time in/out, guard can edit a time. -->
  <div class="modal-backdrop" *ngIf="logbookOpen()" (click)="logbookOpen.set(false)">
    <div class="modal lg" (click)="$event.stopPropagation()">
      <div class="modal-head"><h3>Logbook — time in / out per day</h3><button class="close" (click)="logbookOpen.set(false)">×</button></div>
      <div style="display:flex;gap:.5rem;justify-content:center;align-items:end;flex-wrap:wrap">
        <div><label>Date</label><input type="date" [(ngModel)]="logDate" (change)="loadLogbook()" style="max-width:200px"></div>
        <button (click)="loadLogbook()">Load</button>
      </div>
      <table style="margin-top:.5rem"><tr><th>Time</th><th>Employee</th><th>In / Out</th><th></th></tr>
      <tr *ngFor="let g of logbook()">
        <td>
          <span *ngIf="editingEntry()!==g.id">{{g.occurred_at | date:'shortTime'}}</span>
          <input *ngIf="editingEntry()===g.id" [(ngModel)]="editTime" style="max-width:110px" placeholder="08:15">
        </td>
        <td>{{g.employee_name || g.employee_id}}</td><td>{{g.kind}}{{g.auto ? ' (auto)' : ''}}</td>
        <td style="text-align:right">
          <button *ngIf="editingEntry()!==g.id" (click)="startEditEntry(g)">Edit time</button>
          <button *ngIf="editingEntry()===g.id" class="primary" (click)="saveEntry(g)">Save</button>
          <button *ngIf="editingEntry()===g.id" (click)="editingEntry.set(null)">Cancel</button>
          <button *ngIf="auth.role==='superuser'" (click)="deleteLogEntry(g)">Delete</button>
        </td>
      </tr></table>
      <p *ngIf="!logbook().length" style="color:var(--muted);text-align:center">No entries for this date.</p>
      <p *ngIf="logErr()" style="color:var(--red);text-align:center">{{logErr()}}</p>
    </div>
  </div>

  <!-- Recent scans. -->
  <div class="modal-backdrop" *ngIf="recentOpen()" (click)="recentOpen.set(false)">
    <div class="modal lg" (click)="$event.stopPropagation()">
      <div class="modal-head"><h3>Recent scans</h3><button class="close" (click)="recentOpen.set(false)">×</button></div>
      <table><tr><th>Time</th><th>Employee</th><th>Slot</th><th>Status</th></tr>
      <tr *ngFor="let s of recent() | slice:0:20"><td>{{s.occurred_at | date:'shortTime'}}</td><td>{{s.full_name || '—'}}</td><td>{{(s.slot || s.kind || '—').replace('_',' ')}}</td><td><span class="badge" [class.red]="s.status!=='success'" [class.green]="s.status==='success'">{{s.status}}</span></td></tr></table>
      <p *ngIf="!recent().length" style="color:var(--muted);text-align:center">No scans yet today.</p>
    </div>
  </div>

  <!-- Report a scanner problem. -->
  <div class="modal-backdrop" *ngIf="reportOpen()" (click)="reportOpen.set(false)">
    <div class="modal" (click)="$event.stopPropagation()">
      <div class="modal-head"><h3>Report a scanner problem</h3><button class="close" (click)="reportOpen.set(false)">×</button></div>
      <label>What is wrong?</label>
      <input [(ngModel)]="problem" placeholder="e.g. camera not detected">
      <div style="display:flex;gap:.5rem;justify-content:center;margin-top:1rem"><button class="primary" (click)="report()">Report</button></div>
      <p *ngIf="reported()" style="text-align:center">Reported. The Superuser will see this in the activity log.</p>
    </div>
  </div>

  <div *ngIf="embedded">
    <div class="slot-btns">
      <button [class.active]="slot==='morning_in'" (click)="slot='morning_in'">AM Time In</button>
      <button [class.active]="slot==='morning_out'" (click)="slot='morning_out'">AM Time Out</button>
      <button [class.active]="slot==='afternoon_in'" (click)="slot='afternoon_in'">PM Time In</button>
      <button [class.active]="slot==='afternoon_out'" (click)="slot='afternoon_out'">PM Time Out</button>
    </div>
    <label>Scan QR (USB scanner types here) or paste / type the code</label>
    <input [(ngModel)]="code" (keyup.enter)="scan()" placeholder="SMCHLI:DTR:...">
    <div style="display:flex;gap:.5rem;justify-content:center;margin-top:.5rem"><button class="primary" (click)="scan()">Scan</button></div>
    <div style="margin-top:1rem"><video #video width="100%" style="max-width:480px;background:#000;display:block;margin:0 auto" autoplay muted playsinline></video>
    <p *ngIf="camError()" style="color:var(--red);text-align:center">{{camError()}}</p>
    <div style="display:flex;gap:.5rem;justify-content:center;margin-top:.5rem"><button (click)="startCamera()">Start camera</button><button (click)="stopCamera()">Stop</button></div></div>
  </div>

  <!-- Scan result — pop-up modal (failed / check-in results only; a
       successful employee scan shows the confirmation screen instead). -->
  <div class="modal-backdrop" *ngIf="result()" (click)="closeResult()">
    <div class="modal" (click)="$event.stopPropagation()">
      <div class="scan-result" [class.ok]="result().ok" [class.bad]="!result().ok">
        <div style="font-size:2.2rem">{{result().ok ? '✓' : '✕'}}</div>
        <div class="big">{{result().message}}</div>
        <p *ngIf="result().detail" style="color:var(--muted)">{{result().detail}}</p>
        <div style="display:flex;gap:.5rem;justify-content:center;margin-top:1rem">
          <button class="primary" (click)="closeResult()">Scan again</button>
          <button (click)="closeResult()">Close</button>
        </div>
      </div>
    </div>
  </div>`,
})
export class ScanTerminalComponent implements OnInit, OnDestroy {
  api = inject(ApiService); auth = inject(AuthService);
  @Input() embedded = false;
  @ViewChild('video') video!: ElementRef<HTMLVideoElement>;
  code = ''; result = signal<any>(null); now = signal(new Date());
  guardSession = signal<any>(null);
  confirming = signal<any>(null); countdown = signal(0);
  confirmSeconds = 3; // Superuser-editable (Settings -> Scan terminal).
  private confirmTimer: any; private countdownTimer: any;
  logbookOpen = signal(false); logbook = signal<any[]>([]); logDate = new Date().toISOString().slice(0, 10);
  editingEntry = signal<string | null>(null); editTime = ''; logErr = signal('');
  recentOpen = signal(false); reportOpen = signal(false);
  slot: 'morning_in' | 'morning_out' | 'afternoon_in' | 'afternoon_out' = 'morning_in';
  slotHint = signal('');
  devices = signal<MediaDeviceInfo[]>([]); deviceId = ''; cameraLabel = signal(''); camError = signal('');
  recent = signal<any[]>([]); problem = ''; reported = signal(false);
  private stream: MediaStream | null = null; private raf = 0; private timer: any;
  private paused = false; private canvas: HTMLCanvasElement | null = null;
  async ngOnInit() {
    this.timer = setInterval(() => this.now.set(new Date()), 1000);
    try {
      const s: any = await this.api.get('/api/settings');
      const n = Number(s?.scan_confirmation_seconds);
      if (n >= 1 && n <= 30) this.confirmSeconds = n;
    } catch { /* default 3s stands */ }
    await this.loadGuardSession();
    await this.loadRecent();
    await this.enumerate();
    await this.startCamera(); // auto-start after operator sign-in
  }
  ngOnDestroy() { clearInterval(this.timer); clearTimeout(this.confirmTimer); clearInterval(this.countdownTimer); this.stopCamera(); }
  initials(name?: string): string {
    return (name || '?').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  }
  async enumerate() {
    try {
      const ds = await navigator.mediaDevices.enumerateDevices();
      const cams = ds.filter(d => d.kind === 'videoinput');
      this.devices.set(cams);
      if (!this.deviceId) { const rear = cams.find(c => /back|rear|environment/i.test(c.label)); this.deviceId = rear?.deviceId || cams[0]?.deviceId || ''; }
    } catch { this.camError.set('Could not list cameras.'); }
  }
  async startCamera() {
    this.camError.set(''); this.paused = false;
    try {
      if (!navigator.mediaDevices?.getUserMedia) { this.camError.set('No camera detected on this device. Use a USB scanner or type the code.'); return; }
      this.stopCamera();
      this.stream = await navigator.mediaDevices.getUserMedia({ video: this.deviceId ? { deviceId: { exact: this.deviceId } } : { facingMode: 'environment' } });
      const v = this.video?.nativeElement; if (!v) return;
      v.srcObject = this.stream; await v.play();
      this.cameraLabel.set(this.stream.getVideoTracks()[0]?.label || 'camera');
      await this.enumerate(); // labels are only filled in after permission is granted
      this.loopDecode();
    } catch (e: any) {
      if (e?.name === 'NotAllowedError') this.camError.set('Camera permission denied. Allow camera access, then press Try Camera Again.');
      else if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') { this.deviceId = ''; this.camError.set('That camera could not be opened. Trying the default camera — press Try Camera Again.'); }
      else if (e?.name === 'NotReadableError') this.camError.set('Camera is busy (another app is using it). Close it and press Try Camera Again.');
      else this.camError.set('Camera could not start. Use a USB scanner or type the code.');
    }
  }
  stopCamera() { cancelAnimationFrame(this.raf); this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; }
  private async loopDecode() {
    const BD = (window as any).BarcodeDetector;
    const detector = BD ? new BD({ formats: ['qr_code'] }) : null;
    const tick = async () => {
      const v = this.video?.nativeElement;
      if (v && v.readyState >= 2 && !this.paused) {
        let value = '';
        try {
          if (detector) { const codes = await detector.detect(v); value = codes?.[0]?.rawValue || ''; }
          else { value = this.decodeWithJsQr(v); } // fallback: browsers without BarcodeDetector
        } catch { /* keep scanning */ }
        if (value) { this.code = value; await this.scan(); return; }
      }
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }
  private decodeWithJsQr(v: HTMLVideoElement): string {
    if (!this.canvas) this.canvas = document.createElement('canvas');
    const w = v.videoWidth, h = v.videoHeight; if (!w || !h) return '';
    this.canvas.width = w; this.canvas.height = h;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true }); if (!ctx) return '';
    ctx.drawImage(v, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    return jsQR(img.data, w, h)?.data || '';
  }
  beep(ok: boolean) {
    try {
      const ctx = new AudioContext(); const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = ok ? 880 : 220; o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.15);
    } catch { /* sound is best-effort */ }
  }
  // Before a QR is read the terminal does not know who is scanning, so
  // the suggestion is by time of day only. The server still validates
  // the chosen slot against that employee's own records.
  suggestSlotLocal() {
    const h = new Date().getHours() + new Date().getMinutes() / 60;
    if (h < 10.5) return 'morning_in';
    if (h < 12.5) return 'morning_out';
    if (h < 15) return 'afternoon_in';
    return 'afternoon_out';
  }
  async scan() {
    if (!this.code.trim()) return;
    this.paused = true; // stop decoding while the result shows; camera stays on
    // Guard, not checked in yet: this scan is their own check-in, not an employee scan.
    if (this.auth.role === 'guard' && !this.guardSession() && !this.embedded) {
      try {
        const r: any = await this.api.post('/api/scans/guard-checkin', { payload: this.code.trim() });
        this.guardSession.set(r.session);
        this.result.set({ ok: true, message: r.message, detail: '' });
        this.beep(true);
      } catch (e: any) {
        this.result.set({ ok: false, message: e.error?.error || 'Check-in failed.', detail: '' });
        this.beep(false);
      }
      this.code = ''; return;
    }
    try {
      const r: any = await this.api.post('/api/scans', { payload: this.code.trim(), slot: this.slot });
      this.beep(r.status === 'success');
      if (r.status === 'success' && !this.embedded) {
        // Confirmation screen: photo + details on the left, what/when on
        // the right. It closes by itself; "Scan next" closes it at once.
        const typeLabel: Record<string, string> = { morning_in: 'Morning Time In', morning_out: 'Morning Time Out', afternoon_in: 'Afternoon Time In', afternoon_out: 'Afternoon Time Out' };
        this.confirming.set({ employee: r.employee, message: r.message,
          slotLabel: r.slot ? (typeLabel[r.slot] || r.slot)
            : (r.employee?.attendanceType === 'guard' ? (r.kind === 'in' ? 'Duty Time In' : 'Duty Time Out') : (r.kind === 'in' ? 'Time In' : 'Time Out')),
          time: new Date() });
        this.countdown.set(this.confirmSeconds);
        clearTimeout(this.confirmTimer); clearInterval(this.countdownTimer);
        this.countdownTimer = setInterval(() => this.countdown.set(Math.max(0, this.countdown() - 1)), 1000);
        this.confirmTimer = setTimeout(() => this.closeConfirm(), this.confirmSeconds * 1000);
        if (r.status === 'success') { // auto-advance to the next expected slot
          const order = ['morning_in', 'morning_out', 'afternoon_in', 'afternoon_out'] as const;
          const i = order.indexOf(this.slot);
          if (i >= 0 && i < 3) this.slot = order[i + 1];
        }
      } else {
        this.result.set({ ok: r.status === 'success', message: r.message, detail: r.employee ? `${r.employee.fullName} · ${r.employee.employeeNumber} · ${this.slot.replace('_', ' ')}` : '' });
      }
    } catch (e: any) {
      this.result.set({ ok: false, message: e.error?.error || e.error?.message || 'Scan rejected.', detail: '' });
      this.beep(false);
    }
    this.code = ''; await this.loadRecent();
  }
  closeConfirm() {
    clearTimeout(this.confirmTimer); clearInterval(this.countdownTimer);
    this.confirming.set(null); this.paused = false; this.loopDecode();
  }
  closeResult() { this.result.set(null); this.paused = false; this.loopDecode(); }
  async loadGuardSession() { try { const r: any = await this.api.get('/api/scans/guard-session'); this.guardSession.set(r.session); } catch { this.guardSession.set(null); } }
  async checkout() { await this.api.post('/api/scans/guard-checkout', {}); await this.loadGuardSession(); }
  async toggleLogbook() { this.logbookOpen.set(!this.logbookOpen()); if (this.logbookOpen()) await this.loadLogbook(); }
  async loadLogbook() {
    this.logErr.set('');
    const d: any = await this.api.get(`/api/attendance/day?date=${this.logDate}`);
    const names = new Map((d.perEmployee ?? []).map((e: any) => [e.id, e.full_name]));
    this.logbook.set((d.guardLog ?? []).map((g: any) => ({ ...g, employee_name: names.get(g.employee_id) ?? g.employee_id })));
  }
  startEditEntry(g: any) { this.editingEntry.set(g.id); this.editTime = new Date(g.occurred_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }); }
  async deleteLogEntry(g: any) {
    if (!confirm(`Delete this ${g.kind} entry (${g.employee_name || g.employee_id})? The employee can then scan again for the same slot.`)) return;
    await this.api.del(`/api/attendance/entry/${g.id}`); await this.loadLogbook();
  }
  async saveEntry(g: any) {
    this.logErr.set('');
    try { await this.api.patch(`/api/attendance/entry/${g.id}`, { time: this.editTime }); this.editingEntry.set(null); await this.loadLogbook(); }
    catch (e: any) { this.logErr.set(e.error?.error || 'Could not save the new time.'); }
  }
  async loadRecent() { this.recent.set(await this.api.get('/api/scans/recent')); const s = this.suggestSlotLocal(); this.slot = s as any; this.slotHint.set({ morning_in: 'AM Time In', morning_out: 'AM Time Out', afternoon_in: 'PM Time In', afternoon_out: 'PM Time Out' }[s]); }
  async report() { if (!this.problem.trim()) return; await this.api.post('/api/auth/forgot', { identifier: `Scanner problem: ${this.problem}` }).catch(() => {}); this.reported.set(true); this.problem = ''; }
}
