import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService } from '../core/auth.service';
@Component({
  selector: 'app-activity', standalone: true, imports: [CommonModule],
  template: `<h1>Activity</h1><div class="card"><p *ngFor="let a of list()">{{a.created_at | date:'short'}} — {{a.actor_name}}: {{a.action}} <span *ngIf="a.details">({{a.details | json}})</span></p></div>`,
})
export class ActivityComponent implements OnInit {
  api = inject(ApiService); list = signal<any[]>([]);
  async ngOnInit() { this.list.set(await this.api.get('/api/activity')); }
}
