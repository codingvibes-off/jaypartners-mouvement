const express = require("express");
const { z } = require("zod");
const prisma = require("../lib/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const { anneeNaissance } = require("../lib/validation");
const { depuisParis, versParis } = require("../lib/agenda");
const { ouvrirReservation, estChevauchement } = require("../lib/disponibilites");
const { annulerReservation, lancerEnvois } = require("../lib/commandes");
const { email: configEmail } = require("../lib/configCoaching");

const router = express.Router();
router.use(requireAuth, requireAdmin);

const JOURS = ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI", "SAMEDI", "DIMANCHE"];

const jour = z.iso.date();
const heure = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const enMinutes = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));

const schemaReglages = z.object({
  dureeMin: z.int().min(15).max(240),
  pauseMin: z.int().min(0).max(120),
  delaiMinHeures: z.int().min(0).max(336),
  horizonJours: z.int().min(1).max(180),
});

const schemaPlages = z
  .array(z.object({ jour: z.enum(JOURS), debut: heure, fin: heure }))
  .max(50)
  .refine((plages) => plages.every((p) => p.debut < p.fin), "L'heure de fin doit suivre l'heure de début")
  .refine(
    (plages) =>
      plages.every((a, i) =>
        plages.every((b, j) => i === j || a.jour !== b.jour || a.fin <= b.debut || b.fin <= a.debut),
      ),
    "Deux plages du même jour se chevauchent",
  );

const schemaIndisponibilite = z
  .object({ du: jour, au: jour, motif: z.string().trim().max(200).optional() })
  .refine((x) => x.du <= x.au, "La date de fin doit suivre la date de début");

const schemaReservation = z.object({
  jour,
  heure,
  prenom: z.string().trim().min(1).max(100),
  nom: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email().max(200)),
  telephone: z.string().trim().max(30).optional(),
  anneeNaissance,
});

const schemaClient = z.object({ anneeNaissance });

/** Valide le corps de la requête ; répond 400 et renvoie null s'il est incorrect. */
function valider(schema, req, res) {
  const resultat = schema.safeParse(req.body);
  if (resultat.success) return resultat.data;
  const probleme = resultat.error.issues[0];
  const message = probleme.code === "custom" ? probleme.message : `Champ invalide : ${probleme.path.join(".")}`;
  res.status(400).json({ message });
  return null;
}

// GET /api/admin/agenda -> clients, réglages, horaires, absences, commandes et rendez-vous (30 derniers jours et à venir)
router.get("/", async (req, res) => {
  const maintenant = new Date();
  const [reglages, plages, indisponibilites, reservations, commandes, annulationsNonPrevenues, clients] = await Promise.all([
    prisma.reglageAgenda.findUniqueOrThrow({ where: { id: 1 } }),
    prisma.plageHoraire.findMany({ orderBy: [{ jour: "asc" }, { debutMin: "asc" }] }),
    prisma.indisponibilite.findMany({ where: { fin: { gt: maintenant } }, orderBy: { debut: "asc" } }),
    prisma.reservation.findMany({
      where: {
        debut: { gt: new Date(maintenant.getTime() - 30 * 24 * 3600 * 1000) },
        OR: [{ statut: { not: "EN_ATTENTE_PAIEMENT" } }, { expireLe: { gt: maintenant } }],
      },
      orderBy: { debut: "asc" },
      include: {
        client: true,
        commande: { select: { nomOffre: true, nombreSeances: true, lieu: true, adresseSeance: true } },
      },
    }),
    prisma.commande.findMany({
      where: { statut: { in: ["PAYE", "REMBOURSE"] } },
      orderBy: { payeLe: "desc" },
      take: 50,
      include: {
        facture: { select: { numero: true } },
        emails: { select: { statut: true } },
        reservations: { orderBy: { debut: "asc" }, select: { debut: true, statut: true } },
      },
    }),
    prisma.reservation.findMany({
      where: { fin: { gt: maintenant }, emails: { some: { type: "CLIENT_SEANCE_ANNULEE", statut: "ECHEC" } } },
      orderBy: { debut: "asc" },
      include: { client: true },
    }),
    // Un paiement abandonné crée aussi une fiche : seuls comptent un achat payé ou un rendez-vous confirmé.
    prisma.client.findMany({
      where: {
        OR: [
          { commandes: { some: { statut: "PAYE" } } },
          { reservations: { some: { statut: { in: ["CONFIRMEE", "TERMINEE"] } } } },
        ],
      },
      orderBy: [{ nom: "asc" }, { prenom: "asc" }],
      select: { id: true, prenom: true, nom: true, email: true, anneeNaissance: true },
    }),
  ]);
  const enHeure = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  res.json({
    clients,
    reglages,
    plages: plages.map((p) => ({ jour: p.jour, debut: enHeure(p.debutMin), fin: enHeure(p.finMin) })),
    indisponibilites: indisponibilites.map((x) => ({
      id: x.id,
      du: versParis(x.debut).jour,
      au: versParis(new Date(x.fin.getTime() - 1)).jour,
      motif: x.motif,
    })),
    // Clients retirés d'un créneau que l'e-mail n'a pas pu joindre : à prévenir autrement.
    annulationsNonPrevenues: annulationsNonPrevenues.map((r) => ({
      ...versParis(r.debut),
      client: `${r.client.prenom} ${r.client.nom}`,
      email: r.client.email,
    })),
    emailsConfigures: configEmail().pret,
    commandes: commandes.map((c) => ({
      id: c.id,
      jeton: c.jetonAcces,
      client: `${c.prenom} ${c.nom}`,
      email: c.email,
      telephone: c.telephone,
      lieu: c.lieu,
      adresseSeance: c.adresseSeance,
      rendezVous: c.reservations.map((r) => ({ ...versParis(r.debut), statut: r.statut })),
      nomOffre: c.nomOffre,
      montantPayeCentimes: c.montantPayeCentimes,
      statut: c.statut,
      jour: versParis(c.payeLe).jour,
      seancesRestantes: c.reservations.filter((r) => r.statut === "CONFIRMEE").length,
      nombreSeances: c.nombreSeances,
      facture: c.facture?.numero ?? null,
      emailsNonEnvoyes: c.emails.filter((e) => e.statut !== "ENVOYE").length,
    })),
    reservations: reservations.map((r) => ({ ...r, ...versParis(r.debut), heureFin: versParis(r.fin).heure })),
  });
});

router.put("/clients/:id", async (req, res) => {
  const data = valider(schemaClient, req, res);
  if (!data) return;
  const { count } = await prisma.client.updateMany({
    where: { id: req.params.id },
    data: { anneeNaissance: data.anneeNaissance ?? null },
  });
  if (!count) return res.status(404).json({ message: "Client introuvable" });
  res.status(204).send();
});

router.put("/reglages", async (req, res) => {
  const data = valider(schemaReglages, req, res);
  if (!data) return;
  res.json(await prisma.reglageAgenda.update({ where: { id: 1 }, data }));
});

// Remplace tous les horaires d'ouverture d'un coup.
router.put("/plages", async (req, res) => {
  const plages = valider(schemaPlages, req, res);
  if (!plages) return;
  await prisma.$transaction([
    prisma.plageHoraire.deleteMany(),
    prisma.plageHoraire.createMany({
      data: plages.map((p) => ({ jour: p.jour, debutMin: enMinutes(p.debut), finMin: enMinutes(p.fin) })),
    }),
  ]);
  res.status(204).send();
});

router.post("/indisponibilites", async (req, res) => {
  const data = valider(schemaIndisponibilite, req, res);
  if (!data) return;
  // Jours entiers : de minuit le premier jour à minuit après le dernier.
  const lendemain = new Date(Date.parse(`${data.au}T00:00:00Z`) + 24 * 3600 * 1000).toISOString().slice(0, 10);
  await prisma.indisponibilite.create({
    data: { debut: depuisParis(data.du, 0), fin: depuisParis(lendemain, 0), motif: data.motif || null },
  });
  res.status(201).send();
});

router.delete("/indisponibilites/:id", async (req, res) => {
  await prisma.indisponibilite.deleteMany({ where: { id: req.params.id } });
  res.status(204).send();
});

// Rendez-vous pris hors du site (téléphone, message...) : directement confirmé.
router.post("/reservations", async (req, res) => {
  const data = valider(schemaReservation, req, res);
  if (!data) return;
  const maintenant = new Date();
  const debut = depuisParis(data.jour, enMinutes(data.heure));
  if (debut <= maintenant) return res.status(400).json({ message: "Ce rendez-vous est dans le passé" });

  const { dureeMin } = await prisma.reglageAgenda.findUniqueOrThrow({ where: { id: 1 } });
  const { prenom, nom, email, telephone, anneeNaissance } = data;
  try {
    await prisma.$transaction(async (tx) => {
      await ouvrirReservation(tx);
      const client = await tx.client.upsert({
        where: { email },
        create: { prenom, nom, email, telephone: telephone || null, anneeNaissance },
        update: { prenom, nom, ...(telephone ? { telephone } : {}), ...(anneeNaissance ? { anneeNaissance } : {}) },
      });
      await tx.reservation.create({
        data: {
          clientId: client.id,
          debut,
          fin: new Date(debut.getTime() + dureeMin * 60 * 1000),
          statut: "CONFIRMEE",
        },
      });
    });
  } catch (err) {
    if (estChevauchement(err)) {
      return res.status(409).json({ message: "Un rendez-vous existe déjà sur cet horaire" });
    }
    throw err;
  }
  res.status(201).send();
});

router.post("/reservations/:id/annuler", async (req, res) => {
  const annulee = await annulerReservation(req.params.id);
  if (!annulee) return res.status(404).json({ message: "Rendez-vous introuvable ou déjà annulé" });
  res.status(204).send();
});

// Relance immédiate des e-mails non partis d'une commande.
router.post("/commandes/:id/renvoyer-emails", async (req, res) => {
  if (!configEmail().pret) return res.status(503).json({ message: "Le service d'e-mail n'est pas configuré" });
  await prisma.emailCommande.updateMany({
    where: { commandeId: req.params.id, statut: { not: "ENVOYE" } },
    data: { statut: "A_ENVOYER", tentatives: 0, prochainEssai: new Date() },
  });
  await lancerEnvois();
  res.status(204).send();
});

module.exports = router;
