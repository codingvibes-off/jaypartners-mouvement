// Fichier .ics (RFC 5545) : ajoute les rendez-vous d'une commande à un calendrier.
const { adresseLieu, libelleLieu } = require("./formats");

const dateUtc = (date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");

// Les champs viennent d'un formulaire public : un retour à la ligne non échappé permettrait
// d'injecter de fausses lignes dans le calendrier.
const texte = (valeur) =>
  String(valeur ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/[;,]/g, "\\$&")
    .replace(/\r\n|\r|\n/g, "\\n");

/** Coupe les lignes à 75 octets maximum sans casser un caractère accentué. */
function plier(ligne) {
  const morceaux = [];
  let courant = "";
  for (const caractere of ligne) {
    if (Buffer.byteLength(courant + caractere) > 73) {
      morceaux.push(courant);
      courant = "";
    }
    courant += caractere;
  }
  return [...morceaux, courant].join("\r\n ");
}

/** `commande` : avec ses réservations. L'identifiant stable évite les doublons si on importe deux fois. */
function creerIcs(commande) {
  const c = commande;
  const lieu = [c.lieu === "FITNESS_PARK" && "Fitness Park", adresseLieu(c)].filter(Boolean).join(", ");
  const description = [
    `Client : ${c.prenom} ${c.nom}`,
    `E-mail : ${c.email}`,
    c.telephone && `Téléphone : ${c.telephone}`,
    `Pack : ${c.nomOffre} (${c.nombreSeances} séance${c.nombreSeances > 1 ? "s" : ""})`,
    c.lieu && `Lieu : ${libelleLieu(c.lieu)}`,
  ].filter(Boolean);
  const evenements = c.reservations.flatMap((r, i) => [
    "BEGIN:VEVENT",
    `UID:${r.id}@jaypartners.fr`,
    `DTSTAMP:${dateUtc(new Date())}`,
    `DTSTART:${dateUtc(r.debut)}`,
    `DTEND:${dateUtc(r.fin)}`,
    `SUMMARY:${texte(`Coaching ${c.prenom} ${c.nom}${c.reservations.length > 1 ? ` (${i + 1}/${c.reservations.length})` : ""}`)}`,
    ...(lieu ? [`LOCATION:${texte(lieu)}`] : []),
    `DESCRIPTION:${texte(description.join("\n"))}`,
    "END:VEVENT",
  ]);
  return (
    ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//JayPartners//Coaching//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", ...evenements, "END:VCALENDAR"]
      .map(plier)
      .join("\r\n") + "\r\n"
  );
}

module.exports = { creerIcs };
