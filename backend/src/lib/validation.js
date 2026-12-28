const { z } = require("zod");

// Retourne la valeur seulement si c'est une chaîne non vide, sinon undefined. Les paramètres
// de requête et le corps JSON peuvent contenir des objets ou des tableaux : passés tels quels
// à Prisma, ils deviendraient des opérateurs de filtre (ex: ?niveau[not]=x) ou feraient planter
// la requête.
function texte(valeur, longueurMax = 200) {
  if (typeof valeur !== "string" || !valeur || valeur.length > longueurMax) return undefined;
  return valeur;
}

/** Année de naissance facultative : un champ laissé vide arrive à null. */
const anneeNaissance = z
  .int()
  .min(1900)
  .refine((annee) => annee <= new Date().getFullYear(), "Année de naissance dans le futur")
  .nullish();

module.exports = { texte, anneeNaissance };
