import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DonneesMouvement, Mouvement } from '../models/models';

@Injectable({ providedIn: 'root' })
export class MouvementService {
  private baseUrl = `${environment.apiUrl}/mouvements`;

  constructor(private http: HttpClient) {}

  obtenirTous(): Observable<Mouvement[]> {
    return this.http.get<Mouvement[]>(this.baseUrl);
  }

  /** Crée le mouvement, ou le modifie si `id` est fourni. */
  enregistrer(donnees: DonneesMouvement, id?: string): Observable<Mouvement> {
    return id
      ? this.http.put<Mouvement>(`${this.baseUrl}/${id}`, donnees)
      : this.http.post<Mouvement>(this.baseUrl, donnees);
  }

  obtenirSeances(mouvementId: string): Observable<string[]> {
    return this.http.get<string[]>(`${this.baseUrl}/${mouvementId}/seances`);
  }

  creerUploadVideo(mouvementId: string): Observable<{ uploadURL: string; uid: string }> {
    return this.http.post<{ uploadURL: string; uid: string }>(
      `${this.baseUrl}/${mouvementId}/video-upload-url`,
      {}
    );
  }

  obtenirStatutVideo(mouvementId: string): Observable<{ cfStreamStatus: string }> {
    return this.http.get<{ cfStreamStatus: string }>(
      `${this.baseUrl}/${mouvementId}/video-status`
    );
  }
}
