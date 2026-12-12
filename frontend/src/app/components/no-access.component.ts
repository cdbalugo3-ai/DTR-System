import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AuthService } from '../core/auth.service';
// "User" accounts have no system access for now. They exist so every
// employee has an account (and a QR code). Employees scan at the terminal.
@Component({
  selector: 'app-no-access', standalone: true, imports: [CommonModule],
  template: `
  <div class="card" style="max-width:560px;margin:4rem auto;text-align:center">
    <h2 style="margin-top:0">No system access yet</h2>
    <p>This account is for QR purposes only — it lets the employee have an
    account and a QR code. There is nothing to do here yet.</p>
    <p style="color:var(--muted)">Employees record attendance by scanning their QR at the terminal. If you need access, ask the Superuser.</p>
    <button class="primary" (click)="auth.logout()">Logout</button>
  </div>`,
})
export class NoAccessComponent { auth = inject(AuthService); }
