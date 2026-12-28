const crypto = require("crypto");
const prisma = require("./prisma");
const { obtenirStripe, sessionPayeeEnTotalite } = require("./stripe");
const { creneauxLibres, ouvrirReservation, estChevauchement } = require("./disponibilites");
const { creerFacture } = require("./facture");
const { composer, composerAnnulation, envoyer } = require("./emails");
const { email: configEmail, urlSite } = require("./configCoaching");

const MINUTE = 60 * 1000;
// Stripe impose au moins 30 min avant expiration d'une session. Le créneau reste bloqué un peu
// plus longtemps, pour qu'un paiement de dernière minute ait le temps d'être confirmé.
const DUREE_SESSION = 31 * MINUTE;
const DUREE_BLOCAGE = 36 * MINUTE;
const DUREE_PAIEMENT_DIFFERE = 14 * 24 * 60 * MINUTE;
const TENTATIVES_EMAIL_MAX = 6;

class ErreurCommande extends Error {
  constructor(statut, message) {
    super(message);
    this.statut = statut;
  }
}

/** Bloque les créneaux, enregistre la commande puis ouvre la page de paiement Stripe. */
async function creerCommande({ offreId, creneaux, lieu, adresseSeance, prenom, nom, email, telephone, anneeNaissance }) {
  const offre = await prisma.offre.findFirst({ where: { id: offreId, active: true } });
  if (!offre) throw new ErreurCommande(404, "Offre introuvable");

  const demandes = new Set(creneaux.map((c) => new Date(c).getTime()));
  if (demandes.size !== creneaux.length || demandes.size !== offre.nombreSeances) {
    throw new ErreurCommande(400, `Cette offre comprend exactement ${offre.nombreSeances} créneau(x) différent(s)`);
  }
  const choisis = (await creneauxLibres()).creneaux.filter((c) => demandes.has(c.debut.getTime()));
  if (choisis.length !== demandes.size) throw new ErreurCommande(409, "Un des créneaux n'est plus disponible");

  const maintenant = Date.now();
  const expireLe = new Date(maintenant + DUREE_BLOCAGE);
  let commande;
  try {
    commande = await prisma.$transaction(async (tx) => {
      await ouvrirReservation(tx);
      // Formulaire public : une fiche client existante n'est jamais modifiée avant paiement.
      const client = await tx.client.upsert({
        where: { email },
        create: { prenom, nom, email, telephone: telephone || null, anneeNaissance },
        update: {},
      });
      return tx.commande.create({
        data: {
          jetonAcces: crypto.randomBytes(24).toString("hex"),
          clientId: client.id,
          offreId: offre.id,
          prenom,
          nom,
          email,
          telephone: telephone || null,
          anneeNaissance,
          lieu,
          adresseSeance: lieu === "DOMICILE" ? adresseSeance : null,
          nomOffre: offre.nom,
          nombreSeances: offre.nombreSeances,
          montantCentimes: offre.prixCentimes,
          cgvAccepteesLe: new Date(maintenant),
          expireLe,
          reservations: {
            create: choisis.map(({ debut, fin }) => ({ clientId: client.id, debut, fin, expireLe })),
          },
        },
      });
    });
  } catch (err) {
    if (estChevauchement(err)) throw new ErreurCommande(409, "Un des créneaux n'est plus disponible");
    throw err;
  }

  const retour = `${urlSite()}/coaching/commande/${commande.id}?jeton=${commande.jetonAcces}`;
  try {
    const session = await obtenirStripe().checkout.sessions.create(
      {
        mode: "payment",
        integration_identifier: "jaypartners_coaching_qwhzkvtm",
        locale: "auto",
        customer_email: email,
        billing_address_collection: "required", // l'adresse du client figure sur la facture
        adaptive_pricing: { enabled: false },
        line_items: [
          offre.stripePriceId
            ? { price: offre.stripePriceId, quantity: 1 }
            : {
                price_data: {
                  currency: "eur",
                  unit_amount: offre.prixCentimes,
                  product_data: { name: `Coaching – ${offre.nom} (${offre.nombreSeances} séance${offre.nombreSeances > 1 ? "s" : ""})` },
                },
                quantity: 1,
              },
        ],
        expires_at: Math.floor((maintenant + DUREE_SESSION) / 1000),
        success_url: retour,
        cancel_url: `${retour}&annule=1`,
        client_reference_id: commande.id,
        metadata: { commandeId: commande.id },
        payment_intent_data: { metadata: { commandeId: commande.id } },
      },
      { idempotencyKey: `commande-${commande.id}` },
    );
    await prisma.commande.update({ where: { id: commande.id }, data: { stripeSessionId: session.id } });
    return { url: session.url };
  } catch (err) {
    console.error("Création de session Stripe impossible :", err.message);
    await echouerCommande(commande.id);
    throw new ErreurCommande(502, "Paiement indisponible pour le moment");
  }
}

/** Paiement échoué, expiré ou abandonné : libère les créneaux. Sans effet si déjà payée. */
async function echouerCommande(id) {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.commande.updateMany({ where: { id, statut: "EN_ATTENTE" }, data: { statut: "ECHOUE" } });
    if (!count) return;
    await tx.reservation.updateMany({
      where: { commandeId: id, statut: "EN_ATTENTE_PAIEMENT" },
      data: { statut: "ANNULEE" },
    });
  });
}

/** Seul endroit où une commande devient « Payée ». Appelé uniquement par le webhook signé ;
 *  rejouer le même événement est sans effet. */
async function confirmerPaiement(session, commande) {
  if (!sessionPayeeEnTotalite(session, commande)) {
    console.error(`Paiement incohérent pour la commande ${commande.id} : non confirmé`);
    return;
  }
  const adresse = session.customer_details?.address;
  const paiement = {
    montantPayeCentimes: session.amount_total,
    stripePaymentIntentId: session.payment_intent,
    payeLe: new Date(),
    adresse: adresse
      ? [adresse.line1, adresse.line2, [adresse.postal_code, adresse.city].filter(Boolean).join(" "), adresse.country]
          .filter(Boolean)
          .join("\n")
      : null,
  };
  const enregistrer = (statut, statutReservation, types) =>
    prisma.$transaction(async (tx) => {
      await ouvrirReservation(tx);
      const { count } = await tx.commande.updateMany({
        where: { id: commande.id, statut: { in: ["EN_ATTENTE", "ECHOUE"] } },
        data: { ...paiement, statut },
      });
      if (!count) return;
      await tx.reservation.updateMany({
        where: { commandeId: commande.id },
        data: { statut: statutReservation, expireLe: null },
      });
      const { prenom, nom, telephone, anneeNaissance } = commande;
      await tx.client.update({
        where: { id: commande.clientId },
        data: { prenom, nom, ...(telephone ? { telephone } : {}), ...(anneeNaissance ? { anneeNaissance } : {}) },
      });
      await tx.emailCommande.createMany({ data: types.map((type) => ({ commandeId: commande.id, type })) });
    });

  try {
    await enregistrer("PAYE", "CONFIRMEE", ["ADMIN_RESERVATION", "CLIENT_CONFIRMATION"]);
  } catch (err) {
    if (!estChevauchement(err)) throw err;
    // Paiement arrivé après expiration du blocage, créneau repris entre-temps : on rembourse.
    await obtenirStripe().refunds.create(
      { payment_intent: session.payment_intent },
      { idempotencyKey: `creneau-perdu-${commande.id}` },
    );
    await enregistrer("REMBOURSE", "ANNULEE", ["ADMIN_CRENEAU_PERDU", "CLIENT_CRENEAU_PERDU"]);
  }
  lancerEnvois();
}

/** Paiement différé (ex : prélèvement) : garde les créneaux jusqu'au résultat. */
async function attendrePaiementDiffere(commandeId) {
  const expireLe = new Date(Date.now() + DUREE_PAIEMENT_DIFFERE);
  await prisma.$transaction([
    prisma.commande.updateMany({ where: { id: commandeId, statut: "EN_ATTENTE" }, data: { expireLe } }),
    prisma.reservation.updateMany({ where: { commandeId, statut: "EN_ATTENTE_PAIEMENT" }, data: { expireLe } }),
  ]);
}

/** Remboursement fait depuis Stripe. Total : les séances à venir sont annulées. */
async function enregistrerRemboursement(charge) {
  if (!charge.payment_intent) return;
  await prisma.$transaction(async (tx) => {
    const commande = await tx.commande.findUnique({ where: { stripePaymentIntentId: charge.payment_intent } });
    if (!commande) return;
    await tx.commande.update({
      where: { id: commande.id },
      data: { montantRembourseCentimes: charge.amount_refunded, ...(charge.refunded ? { statut: "REMBOURSE" } : {}) },
    });
    if (charge.refunded) {
      await tx.reservation.updateMany({
        where: { commandeId: commande.id, statut: "CONFIRMEE", debut: { gt: new Date() } },
        data: { statut: "ANNULEE" },
      });
    }
  });
}

/** Aiguille les événements Stripe concernant une commande de coaching. */
async function traiterEvenement(event) {
  const objet = event.data.object;
  if (event.type === "charge.refunded") return enregistrerRemboursement(objet);

  const commandeId = objet.metadata?.commandeId;
  if (!commandeId || !event.type.startsWith("checkout.session.")) return;
  const commande = await prisma.commande.findUnique({ where: { id: commandeId } });
  if (!commande || commande.stripeSessionId !== objet.id) return;

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      if (objet.payment_status === "unpaid") return attendrePaiementDiffere(commandeId);
      return confirmerPaiement(objet, commande);
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed":
      return echouerCommande(commandeId);
  }
}

async function envoyerEmail(id) {
  // Réserve l'envoi : deux passages simultanés n'enverront pas deux fois le même e-mail.
  const { count } = await prisma.emailCommande.updateMany({
    where: { id, statut: "A_ENVOYER", prochainEssai: { lte: new Date() } },
    data: { tentatives: { increment: 1 }, prochainEssai: new Date(Date.now() + 5 * MINUTE) },
  });
  if (!count) return;
  const mail = await prisma.emailCommande.findUniqueOrThrow({
    where: { id },
    include: {
      commande: { include: { facture: true, reservations: { orderBy: { debut: "asc" } } } },
      reservation: { include: { client: true, commande: true } },
    },
  });
  try {
    const contenu = mail.reservation ? composerAnnulation(mail.reservation) : composer(mail.type, mail.commande);
    await envoyer(contenu, `email-${id}`);
    await prisma.emailCommande.update({ where: { id }, data: { statut: "ENVOYE", envoyeLe: new Date(), erreur: null } });
  } catch (err) {
    console.error(`E-mail ${mail.type} (${mail.commandeId ?? mail.reservationId}) non envoyé :`, err.message);
    await prisma.emailCommande.update({
      where: { id },
      data: {
        erreur: err.message.slice(0, 500),
        statut: mail.tentatives >= TENTATIVES_EMAIL_MAX ? "ECHEC" : "A_ENVOYER",
        prochainEssai: new Date(Date.now() + 2 ** mail.tentatives * MINUTE),
      },
    });
  }
}

/** Retire le client d'un créneau et le prévient par e-mail. Renvoie false si déjà annulé. */
async function annulerReservation(id) {
  const annulee = await prisma.$transaction(async (tx) => {
    const { count } = await tx.reservation.updateMany({
      where: { id, statut: "CONFIRMEE" },
      data: { statut: "ANNULEE" },
    });
    if (count) await tx.emailCommande.create({ data: { reservationId: id, type: "CLIENT_SEANCE_ANNULEE" } });
    return count > 0;
  });
  if (annulee) lancerEnvois();
  return annulee;
}

async function traiterEnvois() {
  const sansFacture = await prisma.commande.findMany({ where: { statut: "PAYE", facture: null }, select: { id: true } });
  for (const { id } of sansFacture) {
    await creerFacture(id).catch((err) => console.error(`Facture de la commande ${id} impossible :`, err.message));
  }
  if (!configEmail().pret) return; // les e-mails restent en attente jusqu'à la configuration
  const emails = await prisma.emailCommande.findMany({
    where: {
      statut: "A_ENVOYER",
      prochainEssai: { lte: new Date() },
      // La confirmation part toujours avec sa facture.
      OR: [{ type: { not: "CLIENT_CONFIRMATION" } }, { commande: { facture: { isNot: null } } }],
    },
    select: { id: true },
  });
  for (const { id } of emails) await envoyerEmail(id);
}

let file = Promise.resolve();
/** Factures et e-mails en attente, en arrière-plan : le webhook n'attend pas le service d'e-mail. */
function lancerEnvois() {
  file = file.then(traiterEnvois).catch((err) => console.error("Envois en attente :", err.message));
  return file;
}

/** Tâches régulières : abandons de paiement, séances passées, factures et e-mails à reprendre. */
async function entretien() {
  const maintenant = new Date();
  const expirees = await prisma.commande.findMany({
    where: { statut: "EN_ATTENTE", expireLe: { lte: maintenant } },
    select: { id: true },
  });
  for (const { id } of expirees) await echouerCommande(id);
  await prisma.reservation.updateMany({
    where: { statut: "CONFIRMEE", fin: { lte: maintenant } },
    data: { statut: "TERMINEE" },
  });
  await lancerEnvois();
}

function demarrerEntretien() {
  const passer = () => entretien().catch((err) => console.error("Entretien des réservations :", err.message));
  passer();
  setInterval(passer, MINUTE).unref();
}

module.exports = { ErreurCommande, annulerReservation, creerCommande, echouerCommande, traiterEvenement, lancerEnvois, demarrerEntretien };
