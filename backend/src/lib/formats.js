const { versParis } = require("./agenda");

const formatDate = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** "mardi 5 janvier 2027" (heure de Paris). */
const dateLongue = (date) => formatDate.format(date);

/** 18000 -> "180,00 €" (espaces simples, sûrs dans les PDF). */
const euros = (centimes) => `${(centimes / 100).toFixed(2).replace(".", ",")} €`;

const LIEUX = { FITNESS_PARK: "Salle Fitness Park", DOMICILE: "À domicile" };
const libelleLieu = (lieu) => LIEUX[lieu] ?? "";

const ADRESSE_FITNESS_PARK = "600 Avenue de Paris, 79000 Niort";
/** Où se rendre, pour une commande : la salle ou le domicile indiqué par le client. */
const adresseLieu = ({ lieu, adresseSeance }) => (lieu === "FITNESS_PARK" ? ADRESSE_FITNESS_PARK : adresseSeance);

module.exports = { adresseLieu, libelleLieu, versParis, dateLongue, euros };
