import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  AgendaAdmin,
  CommandeCoaching,
  Creneau,
  NouvelleCommande,
  NouvelleReservation,
  Offre,
  PlageHoraire,
  ReglagesAgenda,
} from '../models/models';

@Injectable({ providedIn: 'root' })
export class CoachingService {
  private baseUrl = `${environment.apiUrl}/coaching`;
  private adminUrl = `${environment.apiUrl}/admin/agenda`;

  constructor(private http: HttpClient) {}

  obtenirOffres(): Observable<Offre[]> {
    return this.http.get<Offre[]>(`${this.baseUrl}/offres`);
  }

  obtenirCreneaux(): Observable<{ dureeMin: number; creneaux: Creneau[] }> {
    return this.http.get<{ dureeMin: number; creneaux: Creneau[] }>(`${this.baseUrl}/creneaux`);
  }

  /** Bloque les créneaux et renvoie l'adresse de la page de paiement Stripe. */
  commander(commande: NouvelleCommande): Observable<{ url: string }> {
    return this.http.post<{ url: string }>(`${this.baseUrl}/commandes`, commande);
  }

  obtenirCommande(id: string, jeton: string): Observable<CommandeCoaching> {
    return this.http.get<CommandeCoaching>(`${this.baseUrl}/commandes/${id}`, { params: { jeton } });
  }

  reprendrePaiement(id: string, jeton: string): Observable<{ url: string }> {
    return this.http.post<{ url: string }>(`${this.baseUrl}/commandes/${id}/reprendre`, {}, { params: { jeton } });
  }

  abandonner(id: string, jeton: string): Observable<unknown> {
    return this.http.post(`${this.baseUrl}/commandes/${id}/abandonner`, {}, { params: { jeton } });
  }

  lienFacture(id: string, jeton: string): string {
    return `${this.baseUrl}/commandes/${id}/facture?jeton=${encodeURIComponent(jeton)}`;
  }

  renvoyerEmails(id: string): Observable<unknown> {
    return this.http.post(`${this.adminUrl}/commandes/${id}/renvoyer-emails`, {});
  }

  obtenirAgenda(): Observable<AgendaAdmin> {
    return this.http.get<AgendaAdmin>(this.adminUrl);
  }

  enregistrerAnneeNaissance(clientId: string, anneeNaissance: number | null): Observable<unknown> {
    return this.http.put(`${this.adminUrl}/clients/${clientId}`, { anneeNaissance });
  }

  enregistrerReglages(reglages: ReglagesAgenda): Observable<unknown> {
    return this.http.put(`${this.adminUrl}/reglages`, reglages);
  }

  enregistrerPlages(plages: PlageHoraire[]): Observable<unknown> {
    return this.http.put(`${this.adminUrl}/plages`, plages);
  }

  ajouterAbsence(absence: { du: string; au: string; motif?: string }): Observable<unknown> {
    return this.http.post(`${this.adminUrl}/indisponibilites`, absence);
  }

  supprimerAbsence(id: string): Observable<unknown> {
    return this.http.delete(`${this.adminUrl}/indisponibilites/${id}`);
  }

  ajouterReservation(reservation: NouvelleReservation): Observable<unknown> {
    return this.http.post(`${this.adminUrl}/reservations`, reservation);
  }

  annulerReservation(id: string): Observable<unknown> {
    return this.http.post(`${this.adminUrl}/reservations/${id}/annuler`, {});
  }
}
