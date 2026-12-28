const { email: configEmail, urlSite } = require("./configCoaching");
const { versParis, dateLongue, euros, adresseLieu, libelleLieu } = require("./formats");
const { creerIcs } = require("./ics");

// Les noms viennent d'un formulaire public : toujours échappés avant d'entrer dans le HTML.
const esc = (texte) =>
  String(texte ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const LIBELLE_STATUT = { PAYE: "Payé", REMBOURSE: "Remboursé", EN_ATTENTE: "En attente", ECHOUE: "Échoué" };

function gabarit(titre, contenu) {
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#0a0a0a;font-family:Inter,Arial,sans-serif;color:#f5f5f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding-bottom:24px;font-size:22px;font-weight:800;color:#f5f5f5">JAY <span style="color:#e879f9">PARTNER'S</span></td></tr>
<tr><td style="background:#161616;border:1px solid #262626;border-radius:16px;padding:28px;font-size:15px;line-height:1.6;color:#f5f5f5">
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.2;color:#f5f5f5">${titre}</h1>${contenu}</td></tr>
<tr><td style="padding-top:20px;font-size:12px;color:#a3a3a3">JayPartners · jaypartners.coach@gmail.com</td></tr>
</table></td></tr></table></body></html>`;
}

const tableau = (lignes) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0">${lignes
    .map(
      ([cle, valeur]) =>
        `<tr><td style="padding:8px 12px 8px 0;border-bottom:1px solid #262626;color:#a3a3a3;vertical-align:top">${cle}</td><td style="padding:8px 0;border-bottom:1px solid #262626;color:#f5f5f5">${valeur}</td></tr>`,
    )
    .join("")}</table>`;

const seances = (commande) =>
  commande.reservations.map((r) => `${dateLongue(r.debut)} à ${versParis(r.debut).heure}`).join("<br>");

const lieu = (c) => esc(libelleLieu(c.lieu)) + (adresseLieu(c) ? `<br>${esc(adresseLieu(c))}` : "");

const lignesClient = (c) => [
  ["Client", esc(`${c.prenom} ${c.nom}`)],
  ["E-mail", esc(c.email)],
  ["Téléphone", esc(c.telephone || "Non communiqué")],
];

/** Séance retirée de l'agenda par l'administrateur. `reservation` : avec client et commande. */
function composerAnnulation(reservation) {
  const { client, commande } = reservation;
  return {
    a: commande?.email ?? client.email,
    sujet: "Votre séance de coaching est annulée – JayPartners",
    html: gabarit(
      "Votre séance est annulée",
      `<p style="margin:0">Bonjour ${esc(commande?.prenom ?? client.prenom)}, cette séance de coaching a été annulée par votre coach :</p>
${tableau([
  ["Séance", `${dateLongue(reservation.debut)} à ${versParis(reservation.debut).heure}`],
  ...(commande ? [["Offre", esc(commande.nomOffre)]] : []),
])}<p style="margin:0">Pour convenir d'une nouvelle date ou pour toute question, répondez simplement à cet e-mail.${commande?.nombreSeances > 1 ? " Vos autres séances ne sont pas concernées." : ""}</p>`,
    ),
  };
}

/** `commande` : avec reservations et facture. */
function composer(type, commande) {
  const c = commande;
  const achat = [
    ["Offre", esc(c.nomOffre)],
    ["Séances", c.nombreSeances],
    ["Rendez-vous", seances(c)],
    ...(c.lieu ? [["Lieu", lieu(c)]] : []),
    ["Montant payé", euros(c.montantPayeCentimes)],
  ];
  const paiement = [
    ["Paiement", LIBELLE_STATUT[c.statut]],
    ["Transaction Stripe", esc(c.stripePaymentIntentId)],
  ];
  switch (type) {
    case "ADMIN_RESERVATION":
      return {
        a: configEmail().admin,
        sujet: "Nouvelle réservation – JayPartners",
        html: gabarit("Nouvelle réservation", `${tableau([...lignesClient(c), ...achat, ...paiement])}<p style="margin:0">Ouvrez le fichier .ics joint pour ajouter ${c.reservations.length > 1 ? "les rendez-vous" : "le rendez-vous"} à votre calendrier.</p>`),
        piecesJointes: [
          {
            filename: "rendez-vous-jaypartners.ics",
            content: Buffer.from(creerIcs(c)).toString("base64"),
            content_type: "text/calendar; charset=utf-8; method=PUBLISH",
          },
        ],
      };
    case "CLIENT_CONFIRMATION":
      return {
        a: c.email,
        sujet: "Confirmation de votre coaching – JayPartners",
        html: gabarit(
          "Votre coaching est confirmé",
          `<p style="margin:0">Bonjour ${esc(c.prenom)}, merci pour votre commande. Votre paiement est confirmé et vos rendez-vous sont réservés.</p>
${tableau(achat)}<p style="margin:0">Votre facture est en pièce jointe. Les horaires sont indiqués en heure de Paris.</p>`,
        ),
        piecesJointes: [{ filename: `${c.facture.numero}.pdf`, content: Buffer.from(c.facture.pdf).toString("base64") }],
      };
    case "ADMIN_CRENEAU_PERDU":
      return {
        a: configEmail().admin,
        sujet: "Paiement remboursé : créneau déjà pris – JayPartners",
        html: gabarit(
          "Paiement remboursé",
          `<p style="margin:0">Ce paiement est arrivé après l'expiration du blocage et un créneau avait été repris. Il a été remboursé automatiquement.</p>${tableau([...lignesClient(c), ...achat, ...paiement])}`,
        ),
      };
    case "CLIENT_CRENEAU_PERDU":
      return {
        a: c.email,
        sujet: "Votre réservation n'a pas pu être confirmée – JayPartners",
        html: gabarit(
          "Votre réservation n'a pas pu être confirmée",
          `<p style="margin:0 0 16px">Bonjour ${esc(c.prenom)}, un des créneaux choisis a été réservé avant la fin de votre paiement. Aucun rendez-vous n'est validé et votre paiement de ${euros(c.montantPayeCentimes)} vous est intégralement remboursé.</p>
<a href="${urlSite()}/coaching" style="display:inline-block;background:#e879f9;color:#0a0a0a;font-weight:800;padding:12px 24px;border-radius:8px;text-decoration:none">Choisir d'autres créneaux</a>`,
        ),
      };
  }
}

/** Envoi via l'API Resend. `cle` évite un doublon si une tentative a abouti sans réponse. */
async function envoyer({ a, sujet, html, piecesJointes }, cle) {
  const config = configEmail();
  const reponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.cle}`,
      "Content-Type": "application/json",
      "Idempotency-Key": cle,
    },
    body: JSON.stringify({ from: config.expediteur, to: [a], reply_to: config.admin, subject: sujet, html, attachments: piecesJointes }),
    signal: AbortSignal.timeout(20000),
  });
  if (!reponse.ok) throw new Error(`Resend ${reponse.status} : ${(await reponse.text()).slice(0, 300)}`);
}

module.exports = { composer, composerAnnulation, envoyer };
