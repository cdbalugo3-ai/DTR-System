// Shared period: ONE selected date/month for the whole app (derived_data_app_checks).
// Dashboard, calendar, DTR and reports all read this — no view keeps its own period.
import { Injectable, signal } from '@angular/core';
@Injectable({ providedIn: 'root' })
export class PeriodService {
  private now = new Date();
  date = signal(new Date().toISOString().slice(0, 10));
  year = signal(this.now.getFullYear());
  month = signal(this.now.getMonth() + 1);
  setDate(d: string) { this.date.set(d); const [y, m] = d.split('-').map(Number); this.year.set(y); this.month.set(m); }
  setMonth(y: number, m: number) { this.year.set(y); this.month.set(m); }
}
