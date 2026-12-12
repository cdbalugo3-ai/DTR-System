import { Routes, CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService, Role } from './core/auth.service';
import { LoginComponent } from './components/login.component';
import { DashboardComponent } from './components/dashboard.component';
import { EmployeesComponent } from './components/employees.component';
import { AttendanceComponent } from './components/attendance.component';
import { GuardRosterComponent } from './components/guard-roster.component';
import { QrAttendanceComponent } from './components/qr-attendance.component';
import { ScanTerminalComponent } from './components/scan-terminal.component';
import { GenerateDtrComponent } from './components/generate-dtr.component';
import { CorrectionsComponent } from './components/corrections.component';
import { ReportsComponent } from './components/reports.component';
import { SettingsComponent } from './components/settings.component';
import { DepartmentsComponent } from './components/departments.component';
import { UsersComponent } from './components/users.component';
import { NoAccessComponent } from './components/no-access.component';
import { ActivityComponent } from './components/activity.component';
const signedIn: CanActivateFn = () => inject(AuthService).signedIn || inject(Router).createUrlTree(['/login']);
const roleGuard = (...roles: Role[]): CanActivateFn => () => {
  const a = inject(AuthService);
  if (!a.signedIn) return inject(Router).createUrlTree(['/login']);
  return roles.includes(a.role!) ? true : inject(Router).createUrlTree([AuthService.landingFor(a.role)]);
};
export const routes: Routes = [
  { path: 'login', component: LoginComponent },
  { path: 'dashboard', component: DashboardComponent, canActivate: [roleGuard('superuser', 'admin')] },
  { path: 'employees', component: EmployeesComponent, canActivate: [roleGuard('superuser', 'admin')] },
  { path: 'attendance', component: AttendanceComponent, canActivate: [roleGuard('superuser', 'admin')] },
  { path: 'guard-roster', component: GuardRosterComponent, canActivate: [roleGuard('superuser', 'admin')] },
  { path: 'qr', component: QrAttendanceComponent, canActivate: [roleGuard('superuser', 'admin')] },
  { path: 'scan', component: ScanTerminalComponent, canActivate: [signedIn] },
  { path: 'dtr', component: GenerateDtrComponent, canActivate: [roleGuard('superuser', 'admin')] },
  { path: 'corrections', component: CorrectionsComponent, canActivate: [roleGuard('superuser', 'admin')] },
  { path: 'reports', component: ReportsComponent, canActivate: [roleGuard('superuser', 'admin')] },
  { path: 'departments', component: DepartmentsComponent, canActivate: [roleGuard('superuser', 'admin')] },
  { path: 'users', component: UsersComponent, canActivate: [roleGuard('superuser')] },
  { path: 'no-access', component: NoAccessComponent, canActivate: [roleGuard('user', 'superuser')] },
  { path: 'settings', component: SettingsComponent, canActivate: [roleGuard('superuser')] },
  { path: 'activity', component: ActivityComponent, canActivate: [signedIn] },
  { path: '', redirectTo: '/dashboard', pathMatch: 'full' },
  { path: '**', redirectTo: '/dashboard' },
];
