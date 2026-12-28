export type Genre = 'HOMME' | 'FEMME' | 'MIXTE';
export type Niveau = 'DEBUTANT' | 'INTERMEDIAIRE' | 'AVANCE';
export type Coach = 'FEMME' | 'HOMME' | 'DUO';
export type JourSemaine = 'LUNDI' | 'MARDI' | 'MERCREDI' | 'JEUDI' | 'VENDREDI' | 'SAMEDI' | 'DIMANCHE';

export interface Mouvement {
  id: string;
  nom: string;
  nomEn?: string;
  description?: string;
  descriptionEn?: string;
  videoUrl: string;
  cfStreamUid?: string;
  cfStreamStatus?: string;
  muscleprincipal?: string;
  muscleprincipalEn?: string;
  musclesSecondaires: string[];
  musclesSecondairesEn?: string[];
  niveau: Niveau;
  materiel: string[];
  materielEn?: string[];
  erreursFrequentes: string[];
  erreursFrequentesEn?: string[];
  regression?: string;
  regressionEn?: string;
  progression?: string;
  progressionEn?: string;
  dureeConseillee?: number;
}

/** Champs saisis par l'administrateur (la vidéo est envoyée à part). */
export type DonneesMouvement = Omit<Mouvement, 'id' | 'videoUrl' | 'cfStreamUid' | 'cfStreamStatus'> & {
  seanceIds: string[];
};

export interface SeanceMouvement {
  id: string;
  ordre: number;
  series?: number;
  repetitions?: string;
  mouvement: Mouvement;
}

export interface Seance {
  id: string;
  titre: string;
  titreEn?: string;
  description?: string;
  descriptionEn?: string;
  genre: Genre;
  coach: Coach;
  niveau: Niveau;
  dureeMin: number;
  imageUrl?: string;
  categorie?: string;
  categorieEn?: string;
  createdAt?: string;
  prixCentimes?: number | null;
  mouvements?: SeanceMouvement[];
}

export interface RangeeSeances {
  categorie: string;
  categorieEn?: string;
  seances: Seance[];
}

export interface User {
  id: string;
  email: string;
  prenom: string;
  role: 'USER' | 'ADMIN';
  xp: number;
  streak: number;
}

export interface ReponseAuth {
  token: string;
  user: User;
}

export interface HistoriqueEntry {
  id: string;
  seanceId: string;
  terminee: boolean;
  xpGagne: number;
  createdAt: string;
  seance?: { titre: string; categorie?: string };
}

export interface ReponseValidation {
  historique: HistoriqueEntry;
  user: User;
}

export interface EngagementHebdomadaire {
  id: string;
  seanceId: string;
  jour: JourSemaine;
  dureeSemaines: number;
  dateDebut: string;
  createdAt: string;
}

export interface Offre {
  id: string;
  nom: string;
  nomEn?: string;
  nombreSeances: number;
  prixCentimes: number;
}

/** `jour` (AAAA-MM-JJ) et `heure` (HH:MM) sont en heure de Paris, calculés par le serveur. */
export interface Creneau {
  debut: string;
  fin: string;
  jour: string;
  heure: string;
}

export interface ReglagesAgenda {
  dureeMin: number;
  pauseMin: number;
  delaiMinHeures: number;
  horizonJours: number;
}

export interface PlageHoraire {
  jour: JourSemaine;
  debut: string;
  fin: string;
}

export interface Indisponibilite {
  id: string;
  du: string;
  au: string;
  motif?: string | null;
}

export interface NouvelleReservation {
  jour: string;
  heure: string;
  prenom: string;
  nom: string;
  email: string;
  telephone?: string;
  anneeNaissance?: number | null;
}

export interface ReservationAdmin {
  id: string;
  jour: string;
  heure: string;
  heureFin: string;
  debut: string;
  statut: 'EN_ATTENTE_PAIEMENT' | 'CONFIRMEE' | 'ANNULEE' | 'TERMINEE';
  client: { prenom: string; nom: string; email: string; telephone?: string | null };
  /** null : rendez-vous ajouté à la main. */
  commande: { nomOffre: string; nombreSeances: number; lieu: LieuSeance | null; adresseSeance: string | null } | null;
}

export type LieuSeance = 'FITNESS_PARK' | 'DOMICILE';

export interface NouvelleCommande {
  offreId: string;
  creneaux: string[];
  prenom: string;
  nom: string;
  email: string;
  telephone?: string;
  anneeNaissance?: number | null;
  cgv: boolean;
  lieu: LieuSeance;
  adresseSeance?: string;
}

export type StatutPaiement = 'EN_ATTENTE' | 'PAYE' | 'ECHOUE' | 'REMBOURSE';

export interface CommandeCoaching {
  offreId: string;
  nomOffre: string;
  nomOffreEn?: string;
  nombreSeances: number;
  montantPayeCentimes: number;
  statut: StatutPaiement;
  lieu: LieuSeance | null;
  adresseSeance: string | null;
  rendezVous: { jour: string; heure: string }[];
  factureDisponible: boolean;
}

export interface CommandeAdmin {
  id: string;
  jeton: string;
  client: string;
  email: string;
  telephone: string | null;
  lieu: LieuSeance | null;
  adresseSeance: string | null;
  rendezVous: { jour: string; heure: string; statut: ReservationAdmin['statut'] }[];
  nomOffre: string;
  montantPayeCentimes: number;
  statut: StatutPaiement;
  jour: string;
  seancesRestantes: number;
  nombreSeances: number;
  facture: string | null;
  emailsNonEnvoyes: number;
}

export interface ClientAdmin {
  id: string;
  prenom: string;
  nom: string;
  email: string;
  anneeNaissance: number | null;
}

export interface AgendaAdmin {
  clients: ClientAdmin[];
  emailsConfigures: boolean;
  annulationsNonPrevenues: { jour: string; heure: string; client: string; email: string }[];
  commandes: CommandeAdmin[];
  reglages: ReglagesAgenda;
  plages: PlageHoraire[];
  indisponibilites: Indisponibilite[];
  reservations: ReservationAdmin[];
}
