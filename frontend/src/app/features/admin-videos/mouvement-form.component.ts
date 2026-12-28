import { Component, EventEmitter, Input, OnInit, Output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DonneesMouvement, Mouvement, Niveau, Seance } from '../../core/models/models';
import { LangService } from '../../core/services/lang.service';
import { MouvementService } from '../../core/services/mouvement.service';
import { SeanceService } from '../../core/services/seance.service';
import { LocalisePipe } from '../../shared/pipes/localise.pipe';

export interface MouvementEnregistre {
  mouvement: Mouvement;
  video: File | null;
}

const enListe = (texte: string, separateur: RegExp) =>
  texte
    .split(separateur)
    .map((element) => element.trim())
    .filter(Boolean);

/** Création d'un mouvement (vidéo obligatoire) ou modification (vidéo inchangée si non fournie). */
@Component({
  selector: 'app-mouvement-form',
  standalone: true,
  imports: [FormsModule, TranslatePipe, LocalisePipe],
  templateUrl: './mouvement-form.component.html',
  styleUrls: ['./mouvement-form.component.css'],
})
export class MouvementFormComponent implements OnInit {
  @Input() mouvement: Mouvement | null = null;
  @Input() existants: Mouvement[] = [];
  @Output() enregistre = new EventEmitter<MouvementEnregistre>();
  @Output() ferme = new EventEmitter<void>();

  readonly niveaux: Niveau[] = ['DEBUTANT', 'INTERMEDIAIRE', 'AVANCE'];
  muscles: string[] = [];
  seances = signal<Seance[]>([]);
  pret = signal(false);
  enCours = signal(false);
  erreur = signal<string | null>(null);
  video: File | null = null;
  seancesChoisies = new Set<string>();

  /** Les listes sont saisies en texte : séparées par des virgules, ou une erreur par ligne. */
  champs = {
    nom: '',
    nomEn: '',
    description: '',
    descriptionEn: '',
    muscleprincipal: '',
    muscleprincipalEn: '',
    musclesSecondaires: '',
    musclesSecondairesEn: '',
    niveau: 'DEBUTANT' as Niveau,
    materiel: '',
    materielEn: '',
    erreursFrequentes: '',
    erreursFrequentesEn: '',
    regression: '',
    regressionEn: '',
    progression: '',
    progressionEn: '',
    dureeConseillee: null as number | null,
  };

  constructor(
    private mouvementService: MouvementService,
    private seanceService: SeanceService,
    private translate: TranslateService,
    public lang: LangService,
  ) {}

  ngOnInit(): void {
    this.muscles = [...new Set(this.existants.map((m) => m.muscleprincipal).filter((m): m is string => !!m))].sort();
    const m = this.mouvement;
    if (m) {
      this.champs = {
        nom: m.nom,
        nomEn: m.nomEn ?? '',
        description: m.description ?? '',
        descriptionEn: m.descriptionEn ?? '',
        muscleprincipal: m.muscleprincipal ?? '',
        muscleprincipalEn: m.muscleprincipalEn ?? '',
        musclesSecondaires: m.musclesSecondaires.join(', '),
        musclesSecondairesEn: (m.musclesSecondairesEn ?? []).join(', '),
        niveau: m.niveau,
        materiel: m.materiel.join(', '),
        materielEn: (m.materielEn ?? []).join(', '),
        erreursFrequentes: m.erreursFrequentes.join('\n'),
        erreursFrequentesEn: (m.erreursFrequentesEn ?? []).join('\n'),
        regression: m.regression ?? '',
        regressionEn: m.regressionEn ?? '',
        progression: m.progression ?? '',
        progressionEn: m.progressionEn ?? '',
        dureeConseillee: m.dureeConseillee ?? null,
      };
    }
    const echec = () => this.erreur.set(this.translate.instant('admin.form.erreurChargement') as string);
    this.seanceService.obtenirToutes().subscribe({
      next: (seances) => {
        this.seances.set(seances);
        if (!m) this.pret.set(true);
      },
      error: echec,
    });
    // Enregistrer sans connaître les séances actuelles les retirerait toutes : on attend de les avoir.
    if (m) {
      this.mouvementService.obtenirSeances(m.id).subscribe({
        next: (ids) => {
          this.seancesChoisies = new Set(ids);
          this.pret.set(true);
        },
        error: echec,
      });
    }
  }

  choisirVideo(event: Event): void {
    this.video = (event.target as HTMLInputElement).files?.[0] ?? null;
  }

  basculerSeance(id: string): void {
    if (!this.seancesChoisies.delete(id)) this.seancesChoisies.add(id);
  }

  enregistrer(): void {
    this.enCours.set(true);
    this.erreur.set(null);
    const c = this.champs;
    const memeMuscle = this.existants.find((m) => m.muscleprincipal === c.muscleprincipal && m.muscleprincipalEn);
    const donnees: DonneesMouvement = {
      ...c,
      muscleprincipalEn: c.muscleprincipalEn || memeMuscle?.muscleprincipalEn,
      musclesSecondaires: enListe(c.musclesSecondaires, /,/),
      musclesSecondairesEn: enListe(c.musclesSecondairesEn, /,/),
      materiel: enListe(c.materiel, /,/),
      materielEn: enListe(c.materielEn, /,/),
      erreursFrequentes: enListe(c.erreursFrequentes, /\n/),
      erreursFrequentesEn: enListe(c.erreursFrequentesEn, /\n/),
      dureeConseillee: c.dureeConseillee ?? undefined,
      seanceIds: [...this.seancesChoisies],
    };
    this.mouvementService.enregistrer(donnees, this.mouvement?.id).subscribe({
      next: (mouvement) => this.enregistre.emit({ mouvement, video: this.video }),
      error: (err: HttpErrorResponse) => {
        this.enCours.set(false);
        this.erreur.set(err.error?.message ?? (this.translate.instant('admin.form.erreur') as string));
      },
    });
  }
}
