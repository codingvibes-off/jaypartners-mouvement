// Calcul des créneaux de coaching. Les horaires sont saisis en heure de Paris et stockés en
// UTC : les conversions passent par ici pour rester justes aux changements d'heure.
const FUSEAU = "Europe/Paris";
const MINUTE = 60 * 1000;
const JOUR = 24 * 60 * MINUTE;
const JOURS = ["DIMANCHE", "LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI", "SAMEDI"];

const formatParis = new Intl.DateTimeFormat("en-GB", {
  timeZone: FUSEAU,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Date UTC -> { jour: "2027-01-31", heure: "09:30" } à Paris. */
function versParis(date) {
  const p = Object.fromEntries(formatParis.formatToParts(date).map(({ type, value }) => [type, value]));
  return { jour: `${p.year}-${p.month}-${p.day}`, heure: `${p.hour}:${p.minute}` };
}

/** Jour "2027-01-31" + minutes depuis minuit (heure de Paris) -> Date UTC. */
function depuisParis(jour, minutes) {
  const voulu = Date.parse(`${jour}T00:00:00Z`) + minutes * MINUTE;
  const decalage = (instant) => {
    const paris = versParis(new Date(instant));
    return Date.parse(`${paris.jour}T${paris.heure}:00Z`) - instant;
  };
  const approx = voulu - decalage(voulu);
  return new Date(voulu - decalage(approx));
}

/** Une réservation occupe l'agenda si elle est confirmée, ou en cours de paiement non expiré. */
function occupeAgenda(reservation, maintenant) {
  if (reservation.statut === "CONFIRMEE") return true;
  return (
    reservation.statut === "EN_ATTENTE_PAIEMENT" &&
    !!reservation.expireLe &&
    reservation.expireLe > maintenant
  );
}

/** Créneaux libres, triés : [{ debut, fin, jour, heure }]. */
function calculerCreneaux({ reglages, plages, indisponibilites, reservations, maintenant }) {
  const pas = (reglages.dureeMin + reglages.pauseMin) * MINUTE;
  const duree = reglages.dureeMin * MINUTE;
  const pause = reglages.pauseMin * MINUTE;
  const premierDebut = maintenant.getTime() + reglages.delaiMinHeures * 60 * MINUTE;
  const actives = reservations.filter((r) => occupeAgenda(r, maintenant));
  const aujourdhui = Date.parse(`${versParis(maintenant).jour}T00:00:00Z`);

  const creneaux = [];
  for (let i = 0; i <= reglages.horizonJours; i++) {
    const date = new Date(aujourdhui + i * JOUR);
    const jour = date.toISOString().slice(0, 10);
    const nomJour = JOURS[date.getUTCDay()];

    for (const plage of plages.filter((p) => p.jour === nomJour)) {
      const finPlage = depuisParis(jour, plage.finMin).getTime();
      for (let t = depuisParis(jour, plage.debutMin).getTime(); t + duree <= finPlage; t += pas) {
        if (t < premierDebut) continue;
        const fin = t + duree;
        if (indisponibilites.some((x) => t < x.fin.getTime() && fin > x.debut.getTime())) continue;
        // Le battement s'applique aussi autour des rendez-vous ajoutés à la main.
        if (actives.some((r) => t < r.fin.getTime() + pause && fin + pause > r.debut.getTime())) continue;
        const debut = new Date(t);
        creneaux.push({ debut, fin: new Date(fin), ...versParis(debut) });
      }
    }
  }
  return creneaux.sort((a, b) => a.debut - b.debut);
}

module.exports = { calculerCreneaux, depuisParis, versParis, occupeAgenda };
