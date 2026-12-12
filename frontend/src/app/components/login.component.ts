import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
@Component({
  selector: 'app-login', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <div style="display:grid;grid-template-columns:1fr 1fr;min-height:70vh;max-width:900px;margin:15vh auto 0;border:1px solid var(--border);border-radius:14px;overflow:hidden;background:#fff" class="login-wrap">
    <div style="background:var(--maroon-dark);color:#fff;padding:2rem">
      <div style="font-weight:700;letter-spacing:1px">SMC DTR SYSTEM</div>
      <p style="font-size:1.2rem;margin-top:2rem">Every time in and out, matched to the guard on duty</p>
      <p style="opacity:.8;font-size:.9rem">Saint Michael College of Hindang, Leyte, Inc.</p>
    </div>
    <div style="padding:2rem">
      <h2 style="margin-top:0">{{setupRequired() ? 'Create the Superuser account' : 'Sign In to System'}}</h2>
      <p *ngIf="error()" style="color:var(--red)">{{error()}}</p>
      <p *ngIf="message()" style="color:var(--green)">{{message()}}</p>
      <form (ngSubmit)="submit()">
        <label>Username or employee number</label>
        <input [(ngModel)]="identifier" name="identifier" required>
        <label *ngIf="setupRequired()">Full name</label>
        <input *ngIf="setupRequired()" [(ngModel)]="fullName" name="fullName" required>
        <label>Password</label>
        <input [(ngModel)]="password" name="password" [type]="showPw ? 'text' : 'password'" required>
        <button type="button" (click)="showPw=!showPw">{{showPw ? 'Hide' : 'Show'}} password</button>
        <label style="display:flex;gap:.4rem;align-items:center"><input type="checkbox" [(ngModel)]="rememberMe" name="rememberMe" style="width:auto"> Keep me signed in</label>
        <button class="primary" type="submit" style="width:100%;margin-top:.8rem">{{setupRequired() ? 'Create Superuser' : 'Sign In to System'}}</button>
      </form>
      <p><a href="#" (click)="forgot(); $event.preventDefault()">Forgot password?</a></p>
      <p style="font-size:.85rem;color:var(--muted)">Employee (User) accounts have no system access — they exist so each employee has an account and a QR code. Employees scan at the terminal.</p>
    </div>
  </div>
  <style>@media(max-width:760px){.login-wrap{grid-template-columns:1fr!important;margin-top:4vh!important}}</style>`,
})
export class LoginComponent {
  auth = inject(AuthService); router = inject(Router);
  identifier = ''; password = ''; fullName = ''; showPw = false; rememberMe = false;
  setupRequired = signal(false); error = signal(''); message = signal('');
  constructor() { this.auth.status().then(s => this.setupRequired.set(s.setupRequired)).catch(() => {}); }
  async submit() {
    this.error.set('');
    try {
      if (this.setupRequired()) {
        await this.auth.setup(this.identifier, this.password, this.fullName);
        this.message.set('Superuser created. Sign in now.');
        this.setupRequired.set(false);
      } else {
        await this.auth.login(this.identifier, this.password, this.rememberMe);
        this.router.navigate([AuthService.landingFor(this.auth.role)]);
      }
    } catch (e: any) { this.error.set(e.error?.error || 'Could not sign in.'); }
  }
  async forgot() {
    if (!this.identifier) { this.error.set('Enter your username or employee number first.'); return; }
    await this.auth.forgot(this.identifier);
    this.message.set('Reset request recorded. The Superuser will help you reset your password.');
  }
}
