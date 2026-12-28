import { Component, OnInit, computed, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { AgendaAdmin, ClientAdmin, CommandeAdmin, JourSemaine, NouvelleReservation, ReservationAdmin } from '../../core/models/models';
import { CoachingService } from '../../core/services/coaching.service';
import { LangService } from '../../core/services/lang.service';
import { IconComponent } from '../../shared/components/icon/icon.component';

const RESERVATION_VIDE: NouvelleReservation = { jour: '', heure: '', prenom: '', nom: '', email: '', telephone: '', anneeNaissance: null };

/** Hauteur de la plus grande barre, en px (la zone de 160 px garde la place du nombre). */
const HAUTEUR_MAX = 130;

/** Âge minimum de chaque tranche du graphe, dans l'ordre d'affichage. */
const TRANCHES = [
  { cle: 'moins18', min: 0 },
  { cle: '18-24', min: 18 },
  { cle: '25-34', min: 25 },
  { cle: '35-44', min: 35 },
  { cle: '45-54', min: 45 },
  { cle: '55-64', min: 55 },
  { cle: '65plus', min: 65 },
];

@Component({
  selector: 'app-admin-agenda',
  standalone: true,
  imports: [FormsModule, RouterLink, TranslatePipe, IconComponent],
  templateUrl: './admin-agenda.component.html',
  styleUrls: ['./admin-agenda.component.css'],
})
export class AdminAgendaComponent implements OnInit {
  readonly jours: JourSemaine[] = ['LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI', 'DIMANCHE'];

  agenda = signal<AgendaAdmin | null>(null);
  message = signal<{ texte: string; erreur: boolean } | null>(null);
  enCours = signal(false);

  absence = { du: '', au: '', motif: '' };
  reservation: NouvelleReservation = { ...RESERVATION_VIDE };

  readonly anneeEnCours = new Date().getFullYear();
  trancheChoisie = signal<string | null>(null);
  plusAgesDabord = signal(false);
  listeOuverte = signal(false);

  /** Âge atteint dans l'année : seule l'année de naissance est connue. */
  private clients = computed(() =>
    (this.agenda()?.clients ?? []).map((c) => {
      const age = c.anneeNaissance === null ? null : this.anneeEnCours - c.anneeNaissance;
      const tranche = age === null ? 'inconnu' : TRANCHES.filter((t) => age >= t.min).at(-1)!.cle;
      return { ...c, age, tranche };
    }),
  );

  tranches = computed(() => {
    const comptes = [...TRANCHES.map((t) => t.cle), 'inconnu'].map((cle) => ({
      cle,
      nombre: this.clients().filter((c) => c.tranche === cle).length,
    }));
    const max = Math.max(1, ...comptes.map((t) => t.nombre));
    return comptes.map((t) => ({ ...t, hauteur: (t.nombre / max) * HAUTEUR_MAX }));
  });

  /** Clients de la tranche choisie, triés par âge ; ceux sans âge connu restent à la fin. */
  clientsAffiches = computed(() => {
    const sens = this.plusAgesDabord() ? -1 : 1;
    return this.clients()
      .filter((c) => !this.trancheChoisie() || c.tranche === this.trancheChoisie())
      .sort((a, b) => {
        if (a.age === null || b.age === null) return Number(a.age === null) - Number(b.age === null);
        return (a.age - b.age) * sens;
      });
  });

  /** Rendez-vous à venir (annulés exclus). */
  aVenir = computed(() => {
    const maintenant = new Date().toISOString();
    return (this.agenda()?.reservations ?? []).filter((r) => r.statut !== 'ANNULEE' && r.debut > maintenant);
  });

  constructor(
    public coaching: CoachingService,
    private translate: TranslateService,
    public lang: LangService,
  ) {}

  ngOnInit(): void {
    this.coaching.obtenirAgenda().subscribe({
      next: (agenda) => this.agenda.set(agenda),
      error: (err) => this.afficherErreur(err),
    });
  }

  choisirTranche(cle: string): void {
    this.trancheChoisie.update((actuelle) => (actuelle === cle ? null : cle));
    this.listeOuverte.set(true);
  }

  enregistrerAnnee(client: ClientAdmin, saisie: string): void {
    this.executer(this.coaching.enregistrerAnneeNaissance(client.id, saisie ? Number(saisie) : null), (frais) => {
      this.trancheChoisie.set(null);
      this.agenda.update((a) => ({ ...a!, clients: frais.clients }));
    });
  }

  ajouterPlage(jour: JourSemaine): void {
    this.agenda()!.plages.push({ jour, debut: '', fin: '' });
  }

  retirerPlage(index: number): void {
    this.agenda()!.plages.splice(index, 1);
  }

  enregistrerPlages(): void {
    this.executer(this.coaching.enregistrerPlages(this.agenda()!.plages));
  }

  enregistrerReglages(): void {
    const { dureeMin, pauseMin, delaiMinHeures, horizonJours } = this.agenda()!.reglages;
    this.executer(this.coaching.enregistrerReglages({ dureeMin, pauseMin, delaiMinHeures, horizonJours }));
  }

  ajouterAbsence(): void {
    this.executer(this.coaching.ajouterAbsence(this.absence), (frais) => {
      this.absence = { du: '', au: '', motif: '' };
      this.agenda.update((a) => ({ ...a!, indisponibilites: frais.indisponibilites }));
    });
  }

  supprimerAbsence(id: string): void {
    this.executer(this.coaching.supprimerAbsence(id), (frais) =>
      this.agenda.update((a) => ({ ...a!, indisponibilites: frais.indisponibilites })),
    );
  }

  ajouterReservation(): void {
    this.executer(this.coaching.ajouterReservation(this.reservation), (frais) => {
      this.reservation = { ...RESERVATION_VIDE };
      this.agenda.update((a) => ({ ...a!, reservations: frais.reservations, clients: frais.clients }));
    });
  }

  annuler(r: ReservationAdmin): void {
    const question = this.translate.instant('agenda.confirmerAnnulation', {
      nom: `${r.client.prenom} ${r.client.nom}`,
      date: `${this.libelleJour(r.jour)} ${r.heure}`,
    }) as string;
    if (!confirm(question)) return;
    this.executer(this.coaching.annulerReservation(r.id), (frais) =>
      this.agenda.update((a) => ({ ...a!, reservations: frais.reservations, commandes: frais.commandes, clients: frais.clients })),
    );
  }

  renvoyerEmails(commande: CommandeAdmin): void {
    this.executer(this.coaching.renvoyerEmails(commande.id), (frais) =>
      this.agenda.update((a) => ({ ...a!, commandes: frais.commandes })),
    );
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

  /** `apres` ne met à jour que sa section : les horaires en cours de saisie ailleurs sont conservés. */
  private executer(action: Observable<unknown>, apres?: (frais: AgendaAdmin) => void): void {
    this.enCours.set(true);
    this.message.set(null);
    action.subscribe({
      next: () => {
        this.enCours.set(false);
        this.message.set({ texte: this.translate.instant('agenda.enregistre') as string, erreur: false });
        if (apres) {
          this.coaching.obtenirAgenda().subscribe({ next: apres, error: (err) => this.afficherErreur(err) });
        }
      },
      error: (err) => this.afficherErreur(err),
    });
  }

  private afficherErreur(err: HttpErrorResponse): void {
    this.enCours.set(false);
    const texte = err.error?.message ?? (this.translate.instant('agenda.erreur') as string);
    this.message.set({ texte, erreur: true });
  }
}
