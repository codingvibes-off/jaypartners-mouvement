import { Component, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Offre } from '../../core/models/models';
import { CoachingService } from '../../core/services/coaching.service';
import { LangService } from '../../core/services/lang.service';
import { LocalisePipe } from '../../shared/pipes/localise.pipe';

@Component({
  selector: 'app-coaching',
  standalone: true,
  imports: [RouterLink, TranslatePipe, LocalisePipe],
  templateUrl: './coaching.component.html',
  styleUrls: ['./coaching.component.css'],
})
export class CoachingComponent implements OnInit {
  offres = signal<Offre[]>([]);
  etat = signal<'chargement' | 'pret' | 'erreur'>('chargement');

  constructor(
    private coaching: CoachingService,
    public lang: LangService,
  ) {}

  ngOnInit(): void {
    this.coaching.obtenirOffres().subscribe({
      next: (offres) => {
        this.offres.set(offres);
        this.etat.set('pret');
      },
      error: () => this.etat.set('erreur'),
    });
  }
}
