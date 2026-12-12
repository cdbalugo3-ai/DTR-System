import { Component, inject, signal, OnInit, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AuthService } from '../core/auth.service';
import { PeriodService } from '../core/period.service';
import jsQR from 'jsqr';
// "User" role: sign in, scan your OWN QR for your own attendance, sign out.
// Nothing else — no employees, DTR, reports or settings.
@Component({
  selector: 'app-my-attendance', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <div class="page-head"><h1 style="margin:0">My Attendance</h1>
    <p style="margin:0;color:var(--muted)">{{auth.user?.fullName}} · {{auth.user?.employeeNumber}} · {{today()}}</p></div>
  <div class="card" *ngIf="mine()">
    <h3 style="margin-top:0">Today</h3>
    <p><span class="badge" *ngIf="mine().countedPresent">Present</span><span class="badge red" *ngIf="mine().status==='absent'">Absent</span><span *ngIf="mine().presentNoLogout"> — no log out yet</span></p>
    <table *ngIf="mine().pairs?.length"><tr><th>Time In</th><th>Time Out</th><th>Credited</th></tr>
    <tr *ngFor="let p of mine().pairs"><td>{{p.timeIn || '—'}}</td><td>{{p.timeOut || '—'}}</td><td>{{p.minutes != null ? (p.minutes / 60 | number:'1.0-2') + 'h' : '—'}}</td></tr></table>
    <p *ngIf="!mine().pairs?.length" style="color:var(--muted)">No time in/out recorded yet today. Scan your QR below.</p>
  </div>
  <div class="card" style="margin-top:1rem">
    <label>1. Choose the slot first — then scan your QR</label>
    <div class="slot-btns">
      <button [class.active]="slot==='morning_in'" (click)="slot='morning_in'">Morning In</button>
      <button [class.active]="slot==='morning_out'" (click)="slot='morning_out'">Morning Out</button>
      <button [class.active]="slot==='afternoon_in'" (click)="slot='afternoon_in'">Afternoon In</button>
      <button [class.active]="slot==='afternoon_out'" (click)="slot='afternoon_out'">Afternoon Out</button>
    </div>
    <label>2. Scan your QR (USB scanner types here) or paste / type the code</label>
    <input [(ngModel)]="code" (keyup.enter)="scan()" placeholder="SMCHLI:DTR:..." autofocus>
    <div style="display:flex;gap:.5rem;justify-content:center;margin-top:.5rem"><button class="primary" (click)="scan()">Scan</button></div>
    <p *ngIf="msg()" style="text-align:center" [style.color]="ok() ? 'var(--green)' : 'var(--red)'">{{msg()}}</p>
  </div>
  <div class="card" style="margin-top:1rem">
    <h3 style="margin-top:0;text-align:center">Camera scanner</h3>
    <p *ngIf="camError()" style="color:var(--red);text-align:center">{{camError()}}</p>
    <video #video width="100%" style="max-width:480px;background:#000;display:block;margin:0 auto;border-radius:12px" autoplay muted playsinline></video>
    <div style="display:flex;gap:.5rem;justify-content:center;margin-top:.5rem"><button (click)="startCamera()">Start camera</button><button (click)="stopCamera()">Stop</button></div>
  </div>
  <div style="text-align:center;margin-top:1rem"><button (click)="auth.logout()">Logout</button></div>`,
})
export class MyAttendanceComponent implements OnInit, OnDestroy {
  api = inject(ApiService); auth = inject(AuthService); period = inject(PeriodService);
  @ViewChild('video') video!: ElementRef<HTMLVideoElement>;
  mine = signal<any>(null); today = signal('');
  code = ''; msg = signal(''); ok = signal(false); camError = signal('');
  slot: 'morning_in' | 'morning_out' | 'afternoon_in' | 'afternoon_out' = 'morning_in';
  private stream: MediaStream | null = null; private raf = 0; private paused = false; private canvas: HTMLCanvasElement | null = null;
  async ngOnInit() { this.today.set(this.period.date()); await this.loadMine(); await this.startCamera(); }
  ngOnDestroy() { this.stopCamera(); }
  async loadMine() {
    const ov: any = await this.api.get(`/api/attendance/overview?date=${this.period.date()}`);
    this.mine.set((ov.perEmployee ?? []).find((e: any) => e.employee_number === this.auth.user?.employeeNumber) ?? null);
  }
  async scan() {
    if (!this.code.trim()) return;
    this.paused = true;
    try {
      const r: any = await this.api.post('/api/scans', { payload: this.code.trim(), slot: this.slot });
      this.ok.set(r.status === 'success'); this.msg.set(r.message);
      if (r.status === 'success') {
        const order = ['morning_in', 'morning_out', 'afternoon_in', 'afternoon_out'] as const;
        const i = order.indexOf(this.slot); if (i >= 0 && i < 3) this.slot = order[i + 1];
      }
    } catch (e: any) { this.ok.set(false); this.msg.set(e.error?.error || e.error?.message || 'Scan rejected.'); }
    this.code = ''; await this.loadMine(); this.paused = false; this.loopDecode();
  }
  async startCamera() {
    this.camError.set(''); this.paused = false;
    try {
      if (!navigator.mediaDevices?.getUserMedia) { this.camError.set('No camera detected on this device. Use a USB scanner or type the code.'); return; }
      this.stopCamera();
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const v = this.video?.nativeElement; if (!v) return;
      v.srcObject = this.stream; await v.play(); this.loopDecode();
    } catch { this.camError.set('Camera could not start. Use a USB scanner or type the code.'); }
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
          else {
            if (!this.canvas) this.canvas = document.createElement('canvas');
            const w = v.videoWidth, h = v.videoHeight;
            if (w && h) {
              this.canvas.width = w; this.canvas.height = h;
              const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) { ctx.drawImage(v, 0, 0, w, h); value = jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data || ''; }
            }
          }
        } catch { /* keep scanning */ }
        if (value) { this.code = value; await this.scan(); return; }
      }
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }
}
