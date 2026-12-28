const express = require("express");
const { z } = require("zod");
const prisma = require("../lib/prisma");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const cloudflareStream = require("../lib/cloudflareStream");
const { texte } = require("../lib/validation");

const router = express.Router();

const texteOptionnel = (max) =>
  z.string().trim().max(max).nullish().transform((valeur) => valeur || null);
const liste = z.array(z.string().trim().min(1).max(200)).max(20).default([]);

const schemaMouvement = z.object({
  nom: z.string().trim().min(1).max(120),
  nomEn: texteOptionnel(120),
  description: texteOptionnel(2000),
  descriptionEn: texteOptionnel(2000),
  muscleprincipal: z.string().trim().min(1).max(80),
  muscleprincipalEn: texteOptionnel(80),
  musclesSecondaires: liste,
  musclesSecondairesEn: liste,
  niveau: z.enum(["DEBUTANT", "INTERMEDIAIRE", "AVANCE"]),
  materiel: liste,
  materielEn: liste,
  erreursFrequentes: liste,
  erreursFrequentesEn: liste,
  regression: texteOptionnel(300),
  regressionEn: texteOptionnel(300),
  progression: texteOptionnel(300),
  progressionEn: texteOptionnel(300),
  dureeConseillee: z.int().min(1).max(3600).nullish().transform((valeur) => valeur ?? null),
  seanceIds: z.array(z.string().max(100)).max(200).default([]),
});

/** Crée (id absent) ou modifie un mouvement et met à jour les séances qui le contiennent. */
async function enregistrer(req, res, id) {
  const resultat = schemaMouvement.safeParse(req.body);
  if (!resultat.success) {
    return res.status(400).json({ message: `Champ invalide : ${resultat.error.issues[0].path.join(".")}` });
  }
  const { seanceIds, ...data } = resultat.data;
  const voulues = [...new Set(seanceIds)];

  const mouvement = await prisma.$transaction(async (tx) => {
    if (id && !(await tx.mouvement.findUnique({ where: { id }, select: { id: true } }))) return null;
    const enregistre = id
      ? await tx.mouvement.update({ where: { id }, data })
      : await tx.mouvement.create({ data });

    const actuelles = await tx.seanceMouvement.findMany({ where: { mouvementId: enregistre.id } });
    await tx.seanceMouvement.deleteMany({ where: { mouvementId: enregistre.id, seanceId: { notIn: voulues } } });
    const dejaLa = new Set(actuelles.map((s) => s.seanceId));
    const aAjouter = await tx.seance.findMany({
      where: { id: { in: voulues.filter((s) => !dejaLa.has(s)) } },
      select: { id: true, mouvements: { orderBy: { ordre: "desc" }, take: 1, select: { ordre: true } } },
    });
    // Placé à la fin de chaque séance.
    await tx.seanceMouvement.createMany({
      data: aAjouter.map((s) => ({
        seanceId: s.id,
        mouvementId: enregistre.id,
        ordre: (s.mouvements[0]?.ordre ?? 0) + 1,
      })),
    });
    return enregistre;
  });
  if (!mouvement) return res.status(404).json({ message: "Mouvement introuvable" });
  res.status(id ? 200 : 201).json(mouvement);
}

// GET /api/mouvements?niveau=DEBUTANT&muscle=Fessiers&q=squat
router.get("/", async (req, res) => {
  const niveau = texte(req.query.niveau);
  const muscle = texte(req.query.muscle);
  const q = texte(req.query.q);

  const where = {
    AND: [
      niveau ? { niveau } : {},
      muscle ? { muscleprincipal: { equals: muscle, mode: "insensitive" } } : {},
      q ? { nom: { contains: q, mode: "insensitive" } } : {},
    ],
  };

  const mouvements = await prisma.mouvement.findMany({ where, orderBy: { nom: "asc" } });
  res.json(mouvements);
});

router.get("/:id", async (req, res) => {
  const mouvement = await prisma.mouvement.findUnique({ where: { id: req.params.id } });
  if (!mouvement) return res.status(404).json({ message: "Mouvement introuvable" });
  res.json(mouvement);
});

// Création et modification (admin). La vidéo est envoyée ensuite, voir /video-upload-url.
router.post("/", requireAuth, requireAdmin, (req, res) => enregistrer(req, res));
router.put("/:id", requireAuth, requireAdmin, (req, res) => enregistrer(req, res, req.params.id));

// GET /api/mouvements/:id/seances (admin) -> identifiants des séances contenant ce mouvement
router.get("/:id/seances", requireAuth, requireAdmin, async (req, res) => {
  const liens = await prisma.seanceMouvement.findMany({
    where: { mouvementId: req.params.id },
    select: { seanceId: true },
  });
  res.json(liens.map((l) => l.seanceId));
});

// POST /api/mouvements/:id/video-upload-url (admin) - démarre un upload direct Cloudflare Stream
router.post("/:id/video-upload-url", requireAuth, requireAdmin, async (req, res) => {
  const mouvement = await prisma.mouvement.findUnique({ where: { id: req.params.id } });
  if (!mouvement) return res.status(404).json({ message: "Mouvement introuvable" });

  try {
    const { uploadURL, uid } = await cloudflareStream.creerUploadDirect();
    await prisma.mouvement.update({
      where: { id: mouvement.id },
      data: { cfStreamUid: uid, cfStreamStatus: "uploading" },
    });
    res.json({ uploadURL, uid });
  } catch (err) {
    res.status(502).json({ message: err.message });
  }
});

// GET /api/mouvements/:id/video-status (admin) - interroge le statut d'encodage Cloudflare
router.get("/:id/video-status", requireAuth, requireAdmin, async (req, res) => {
  const mouvement = await prisma.mouvement.findUnique({ where: { id: req.params.id } });
  if (!mouvement) return res.status(404).json({ message: "Mouvement introuvable" });
  if (!mouvement.cfStreamUid) {
    return res.status(400).json({ message: "Aucun upload en cours pour ce mouvement" });
  }

  try {
    const { statut } = await cloudflareStream.obtenirStatut(mouvement.cfStreamUid);
    await prisma.mouvement.update({
      where: { id: mouvement.id },
      data: { cfStreamStatus: statut },
    });
    res.json({ cfStreamStatus: statut });
  } catch (err) {
    res.status(502).json({ message: err.message });
  }
});

module.exports = router;
