const prisma = require("./prisma");
const { calculerCreneaux } = require("./agenda");

/** Créneaux libres à l'instant présent : seule source utilisée pour afficher ET pour réserver. */
async function creneauxLibres() {
  const maintenant = new Date();
  const [reglages, plages, indisponibilites, reservations] = await Promise.all([
    prisma.reglageAgenda.findUniqueOrThrow({ where: { id: 1 } }),
    prisma.plageHoraire.findMany(),
    prisma.indisponibilite.findMany({ where: { fin: { gt: maintenant } } }),
    prisma.reservation.findMany({
      where: { fin: { gt: maintenant }, statut: { in: ["CONFIRMEE", "EN_ATTENTE_PAIEMENT"] } },
      select: { debut: true, fin: true, statut: true, expireLe: true },
    }),
  ]);
  return {
    dureeMin: reglages.dureeMin,
    creneaux: calculerCreneaux({ reglages, plages, indisponibilites, reservations, maintenant }),
  };
}

/** À appeler en début de toute transaction qui occupe un créneau : les réservations passent une
 *  par une (sinon deux demandes simultanées s'interbloquent), et les blocages expirés sont libérés. */
async function ouvrirReservation(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('agenda-coaching'))`;
  await tx.reservation.updateMany({
    where: { statut: "EN_ATTENTE_PAIEMENT", expireLe: { lte: new Date() } },
    data: { statut: "ANNULEE" },
  });
}

/** Vrai si la base a refusé un rendez-vous qui en chevauche un autre. */
const estChevauchement = (err) => String(err?.message).includes("Reservation_sans_chevauchement");

module.exports = { creneauxLibres, ouvrirReservation, estChevauchement };
