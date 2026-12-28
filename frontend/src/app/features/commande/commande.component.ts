import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { CommandeCoaching } from '../../core/models/models';
import { CoachingService } from '../../core/services/coaching.service';
import { LangService } from '../../core/services/lang.service';
import { LocalisePipe } from '../../shared/pipes/localise.pipe';

const INTERVALLE_MS = 2000;
const ATTENTE_LONGUE_MS = 60_000;

/** Page de retour de Stripe. Elle n'affiche « payé » que si le webhook l'a enregistré. */
@Component({
  selector: 'app-commande',
  standalone: true,
  imports: [TranslatePipe, LocalisePipe],
  templateUrl: './commande.component.html',
  styleUrls: ['./commande.component.css'],
})
export class CommandeComponent implements OnInit, OnDestroy {
  commande = signal<CommandeCoaching | null>(null);
  introuvable = signal(false);
  attenteLongue = signal(false);
  enCours = signal(false);
  erreur = signal(false);
  /** Retour par le bouton « annuler » de Stripe. */
  annule = signal(false);

  vue = computed<'paye' | 'echec' | 'attente' | 'rembourse'>(() => {
    switch (this.commande()?.statut) {
      case 'PAYE':
        return 'paye';
      case 'REMBOURSE':
        return 'rembourse';
      case 'ECHOUE':
        return 'echec';
      default:
        return this.annule() ? 'echec' : 'attente';
    }
  });

  private id = '';
  private jeton = '';
  private debut = Date.now();
  private minuteur?: ReturnType<typeof setTimeout>;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private coaching: CoachingService,
    public lang: LangService,
  ) {}

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') ?? '';
    this.jeton = this.route.snapshot.queryParamMap.get('jeton') ?? '';
    this.annule.set(this.route.snapshot.queryParamMap.has('annule'));
    this.actualiser();
  }

  ngOnDestroy(): void {
    clearTimeout(this.minuteur);
  }

  get lienFacture(): string {
    return this.coaching.lienFacture(this.id, this.jeton);
  }

  reprendre(): void {
    this.enCours.set(true);
    this.erreur.set(false);
    this.coaching.reprendrePaiement(this.id, this.jeton).subscribe({
      next: ({ url }) => (window.location.href = url),
      error: () => this.signalerErreur(),
    });
  }

  autresCreneaux(): void {
    this.enCours.set(true);
    this.erreur.set(false);
    this.coaching.abandonner(this.id, this.jeton).subscribe({
      next: () => this.router.navigate(['/coaching', this.commande()!.offreId]),
      error: () => this.signalerErreur(),
    });
  }

  libelleJour(jour: string): string {
    const locale = this.lang.langue() === 'en' ? 'en-GB' : 'fr-FR';
    return new Date(`${jour}T12:00:00Z`).toLocaleDateString(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }

  private signalerErreur(): void {
    this.enCours.set(false);
    this.erreur.set(true);
    this.actualiser(); // le statut a pu changer entre-temps (payé, expiré)
  }

  /** Interroge le serveur tant que le paiement est en attente ou que la facture se prépare. */
  private actualiser(): void {
    clearTimeout(this.minuteur);
    this.coaching.obtenirCommande(this.id, this.jeton).subscribe({
      next: (commande) => {
        this.commande.set(commande);
        const ecoule = Date.now() - this.debut;
        this.attenteLongue.set(ecoule > ATTENTE_LONGUE_MS);
        const enAttente = commande.statut === 'EN_ATTENTE' || (commande.statut === 'PAYE' && !commande.factureDisponible);
        if (enAttente) this.programmer(ecoule);
      },
      error: (err) => {
        if (err.status === 404) this.introuvable.set(true);
        else this.programmer(ATTENTE_LONGUE_MS + 1); // réseau coupé : on réessaie doucement
      },
    });
  }

  private programmer(ecoule: number): void {
    this.minuteur = setTimeout(() => this.actualiser(), ecoule > ATTENTE_LONGUE_MS ? INTERVALLE_MS * 5 : INTERVALLE_MS);
  }
}
