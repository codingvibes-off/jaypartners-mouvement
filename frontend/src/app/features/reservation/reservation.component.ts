import { Component, OnInit, computed, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Creneau, LieuSeance, Offre } from '../../core/models/models';
import { CoachingService } from '../../core/services/coaching.service';
import { LangService } from '../../core/services/lang.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { LocalisePipe } from '../../shared/pipes/localise.pipe';

interface CaseJour {
  cle: string;
  numero: number;
}

@Component({
  selector: 'app-reservation',
  standalone: true,
  imports: [FormsModule, RouterLink, TranslatePipe, LocalisePipe, IconComponent],
  templateUrl: './reservation.component.html',
  styleUrls: ['./reservation.component.css'],
})
export class ReservationComponent implements OnInit {
  etat = signal<'chargement' | 'pret' | 'erreur'>('chargement');
  offre = signal<Offre | null>(null);
  dureeMin = signal(0);
  creneaux = signal<Creneau[]>([]);
  selection = signal<Creneau[]>([]);
  /** Mois affiché, "AAAA-MM". */
  mois = signal(this.aujourdhui().slice(0, 7));
  jourOuvert = signal<string | null>(null);

  etape = signal<'creneaux' | 'coordonnees'>('creneaux');
  envoiEnCours = signal(false);
  erreur = signal<string | null>(null);
  readonly lieux: LieuSeance[] = ['FITNESS_PARK', 'DOMICILE'];
  lieu: LieuSeance | null = null;
  adresseSeance = '';
  coordonnees = { prenom: '', nom: '', email: '', telephone: '', anneeNaissance: null as number | null, cgv: false };
  readonly anneeEnCours = new Date().getFullYear();
  readonly liensLegaux = environment.liensLegaux;

  creneauxParJour = computed(() => {
    const parJour = new Map<string, Creneau[]>();
    for (const c of this.creneaux()) parJour.set(c.jour, [...(parJour.get(c.jour) ?? []), c]);
    return parJour;
  });

  creneauxDuJour = computed(() => this.creneauxParJour().get(this.jourOuvert() ?? '') ?? []);
  complet = computed(() => this.selection().length === this.offre()?.nombreSeances);

  premierMois = computed(() => (this.creneaux()[0]?.jour ?? this.aujourdhui()).slice(0, 7));
  dernierMois = computed(() => (this.creneaux().at(-1)?.jour ?? this.aujourdhui()).slice(0, 7));

  /** Cases du mois affiché ; null = case vide avant le 1er (semaine commençant le lundi). */
  cases = computed<(CaseJour | null)[]>(() => {
    const [annee, mois] = this.mois().split('-').map(Number);
    const vides = (new Date(annee, mois - 1, 1).getDay() + 6) % 7;
    const nbJours = new Date(annee, mois, 0).getDate();
    return [
      ...Array<null>(vides).fill(null),
      ...Array.from({ length: nbJours }, (_, i) => ({
        cle: `${this.mois()}-${String(i + 1).padStart(2, '0')}`,
        numero: i + 1,
      })),
    ];
  });

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private coaching: CoachingService,
    private translate: TranslateService,
    public lang: LangService,
  ) {}

  ngOnInit(): void {
    const offreId = this.route.snapshot.paramMap.get('offreId');
    forkJoin([this.coaching.obtenirOffres(), this.coaching.obtenirCreneaux()]).subscribe({
      next: ([offres, { dureeMin, creneaux }]) => {
        const offre = offres.find((o) => o.id === offreId);
        if (!offre) {
          this.router.navigate(['/coaching']);
          return;
        }
        this.offre.set(offre);
        this.dureeMin.set(dureeMin);
        this.creneaux.set(creneaux);
        this.mois.set(this.premierMois());
        this.jourOuvert.set(creneaux[0]?.jour ?? null);
        this.etat.set('pret');
      },
      error: () => this.etat.set('erreur'),
    });
  }

  changerMois(delta: number): void {
    const [annee, mois] = this.mois().split('-').map(Number);
    const cible = new Date(annee, mois - 1 + delta, 1);
    this.mois.set(`${cible.getFullYear()}-${String(cible.getMonth() + 1).padStart(2, '0')}`);
  }

  estChoisi(creneau: Creneau): boolean {
    return this.selection().some((c) => c.debut === creneau.debut);
  }

  jourAvecChoix(jour: string): boolean {
    return this.selection().some((c) => c.jour === jour);
  }

  /** Ajoute ou retire un créneau, sans jamais dépasser le nombre de séances du pack. */
  basculer(creneau: Creneau): void {
    if (this.estChoisi(creneau)) {
      this.selection.update((s) => s.filter((c) => c.debut !== creneau.debut));
    } else if (!this.complet()) {
      this.selection.update((s) => [...s, creneau].sort((a, b) => a.debut.localeCompare(b.debut)));
    }
  }

  payer(): void {
    this.envoiEnCours.set(true);
    this.erreur.set(null);
    this.coaching
      .commander({
        ...this.coordonnees,
        offreId: this.offre()!.id,
        creneaux: this.selection().map((c) => c.debut),
        lieu: this.lieu!,
        ...(this.lieu === 'DOMICILE' ? { adresseSeance: this.adresseSeance } : {}),
      })
      .subscribe({
        next: ({ url }) => (window.location.href = url),
        error: (err: HttpErrorResponse) => {
          this.envoiEnCours.set(false);
          if (err.status === 409) {
            this.rechargerCreneaux();
            return;
          }
          const cle = { 400: 'coaching.erreurFormulaire', 429: 'coaching.erreurTentatives', 503: 'coaching.erreurIndisponible' }[err.status];
          this.erreur.set(this.translate.instant(cle ?? 'coaching.erreurPaiement') as string);
        },
      });
  }

  /** Un créneau choisi vient d'être pris : on garde ceux qui sont encore libres. */
  private rechargerCreneaux(): void {
    this.etape.set('creneaux');
    this.erreur.set(this.translate.instant('coaching.erreurCreneauPris') as string);
    this.coaching.obtenirCreneaux().subscribe(({ creneaux }) => {
      this.creneaux.set(creneaux);
      const libres = new Set(creneaux.map((c) => c.debut));
      this.selection.update((s) => s.filter((c) => libres.has(c.debut)));
    });
  }

  private aujourdhui(): string {
    return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  }

  libelleMois(): string {
    return this.formater(`${this.mois()}-01`, { month: 'long', year: 'numeric' });
  }

  libelleJour(jour: string): string {
    return this.formater(jour, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  private formater(jour: string, options: Intl.DateTimeFormatOptions): string {
    const locale = this.lang.langue() === 'en' ? 'en-GB' : 'fr-FR';
    return new Date(`${jour}T12:00:00Z`).toLocaleDateString(locale, { ...options, timeZone: 'UTC' });
  }
}
