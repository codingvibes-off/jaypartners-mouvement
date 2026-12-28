const express = require("express");
const rateLimit = require("express-rate-limit");
const { z } = require("zod");
const prisma = require("../lib/prisma");
const { texte, anneeNaissance } = require("../lib/validation");
const { versParis } = require("../lib/agenda");
const { creneauxLibres } = require("../lib/disponibilites");
const { obtenirStripe } = require("../lib/stripe");
const { manquesPaiement } = require("../lib/configCoaching");
const { ErreurCommande, creerCommande, echouerCommande } = require("../lib/commandes");

const router = express.Router();

// Chaque commande bloque des créneaux : on limite les tentatives par visiteur.
const limiteCommandes = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Trop de tentatives, réessaie dans quelques minutes." },
});

const schemaCommande = z
  .object({
    offreId: z.string().max(100),
    creneaux: z.array(z.iso.datetime()).min(1).max(20),
    prenom: z.string().trim().min(1).max(100),
    nom: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().pipe(z.email().max(200)),
    telephone: z.string().trim().max(30).regex(/^[+\d\s().-]*$/).optional(),
    anneeNaissance,
    cgv: z.literal(true),
    lieu: z.enum(["FITNESS_PARK", "DOMICILE"]),
    adresseSeance: z.string().trim().max(300).optional(),
  })
  .refine((c) => c.lieu !== "DOMICILE" || !!c.adresseSeance, { path: ["adresseSeance"] });

// GET /api/coaching/offres -> packs de coaching en vente
router.get("/offres", async (req, res) => {
  const offres = await prisma.offre.findMany({
    where: { active: true },
    orderBy: { ordre: "asc" },
    select: { id: true, nom: true, nomEn: true, nombreSeances: true, prixCentimes: true },
  });
  res.json(offres);
});

// GET /api/coaching/creneaux -> créneaux libres uniquement. Aucune donnée sur les rendez-vous
// existants n'est exposée.
router.get("/creneaux", async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(await creneauxLibres());
});

// POST /api/coaching/commandes -> bloque les créneaux et renvoie l'adresse de paiement Stripe.
// Le prix n'est jamais lu dans la requête : il vient de l'offre en base.
router.post("/commandes", limiteCommandes, async (req, res) => {
  const resultat = schemaCommande.safeParse(req.body);
  if (!resultat.success) {
    return res.status(400).json({ message: `Champ invalide : ${resultat.error.issues[0].path.join(".")}` });
  }
  const manques = manquesPaiement();
  if (manques.length) {
    console.error("Paiement coaching non configuré :", manques.join(", "));
    return res.status(503).json({ message: "Le paiement en ligne n'est pas encore disponible" });
  }
  try {
    res.status(201).json(await creerCommande(resultat.data));
  } catch (err) {
    if (!(err instanceof ErreurCommande)) throw err;
    res.status(err.statut).json({ message: err.message });
  }
});

// Le client accède à sa commande avec le jeton secret reçu dans l'adresse de retour.
router.use("/commandes/:id", async (req, res, next) => {
  const jetonAcces = texte(req.query.jeton);
  const commande = jetonAcces
    ? await prisma.commande.findFirst({
        where: { id: req.params.id, jetonAcces },
        include: {
          offre: { select: { nomEn: true } },
          facture: { select: { numero: true } },
          reservations: { orderBy: { debut: "asc" }, select: { debut: true } },
        },
      })
    : null;
  if (!commande) return res.status(404).json({ message: "Commande introuvable" });
  res.set("Cache-Control", "no-store");
  req.commande = commande;
  next();
});

// Statut enregistré en base par le webhook : revenir de Stripe ne suffit pas à être « payé ».
router.get("/commandes/:id", (req, res) => {
  const c = req.commande;
  res.json({
    offreId: c.offreId,
    nomOffre: c.nomOffre,
    nomOffreEn: c.offre.nomEn,
    nombreSeances: c.nombreSeances,
    montantPayeCentimes: c.montantPayeCentimes,
    statut: c.statut,
    lieu: c.lieu,
    adresseSeance: c.adresseSeance,
    rendezVous: c.reservations.map((r) => versParis(r.debut)),
    factureDisponible: !!c.facture,
  });
});

router.get("/commandes/:id/facture", async (req, res) => {
  const facture = await prisma.facture.findUnique({ where: { commandeId: req.commande.id } });
  if (!facture) return res.status(404).json({ message: "Facture pas encore disponible" });
  res.set("Content-Disposition", `attachment; filename="${facture.numero}.pdf"`);
  res.type("application/pdf").send(Buffer.from(facture.pdf));
});

// Reprend la même page de paiement, sans nouvelle commande ni double paiement possible.
router.post("/commandes/:id/reprendre", async (req, res) => {
  const { statut, stripeSessionId } = req.commande;
  if (statut === "EN_ATTENTE" && stripeSessionId) {
    const session = await obtenirStripe().checkout.sessions.retrieve(stripeSessionId);
    if (session.status === "open") return res.json({ url: session.url });
  }
  res.status(409).json({ message: "Ce paiement ne peut plus être repris" });
});

// Abandon explicite : ferme la page de paiement Stripe AVANT de libérer les créneaux.
router.post("/commandes/:id/abandonner", async (req, res) => {
  const { id, statut, stripeSessionId } = req.commande;
  if (statut === "EN_ATTENTE" && stripeSessionId) {
    const { sessions } = obtenirStripe().checkout;
    const session = await sessions.retrieve(stripeSessionId);
    if (session.status === "complete") {
      return res.status(409).json({ message: "Le paiement est en cours de confirmation" });
    }
    if (session.status === "open") await sessions.expire(stripeSessionId);
    await echouerCommande(id);
  }
  res.status(204).send();
});

module.exports = router;
