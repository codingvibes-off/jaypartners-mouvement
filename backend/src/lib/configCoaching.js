// Réglages du parcours de réservation, lus dans l'environnement à chaque appel.
const { env } = process;

function entreprise() {
  const infos = {
    nom: env.ENTREPRISE_NOM,
    adresse: env.ENTREPRISE_ADRESSE,
    siret: env.ENTREPRISE_SIRET,
    tva: env.ENTREPRISE_TVA,
    numeroTva: env.ENTREPRISE_NUMERO_TVA,
  };
  const tauxTva = infos.tva === "franchise" ? 0 : Number(infos.tva);
  const tvaValide = infos.tva === "franchise" || (tauxTva > 0 && tauxTva < 100 && !!infos.numeroTva);
  return { ...infos, tauxTva, complete: !!(infos.nom && infos.adresse && infos.siret && tvaValide) };
}

function email() {
  return {
    cle: env.RESEND_API_KEY,
    expediteur: env.EMAIL_EXPEDITEUR,
    admin: env.EMAIL_ADMIN || "jaypartners.coach@gmail.com",
    pret: !!(env.RESEND_API_KEY && env.EMAIL_EXPEDITEUR),
  };
}

/** Ce qui manque pour encaisser. Sans webhook, un paiement ne serait jamais confirmé ; en
 *  production, on n'encaisse pas non plus sans pouvoir facturer et écrire au client. */
function manquesPaiement() {
  const manques = [];
  if (!env.STRIPE_SECRET_KEY) manques.push("STRIPE_SECRET_KEY");
  if (!env.STRIPE_WEBHOOK_SECRET) manques.push("STRIPE_WEBHOOK_SECRET");
  if (env.NODE_ENV === "production") {
    if (!entreprise().complete) manques.push("ENTREPRISE_*");
    if (!email().pret) manques.push("RESEND_API_KEY / EMAIL_EXPEDITEUR");
  }
  return manques;
}

const urlSite = () => env.FRONTEND_URL || "http://localhost:4200";

module.exports = { entreprise, email, manquesPaiement, urlSite };
