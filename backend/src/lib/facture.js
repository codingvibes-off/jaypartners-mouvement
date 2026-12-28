const PDFDocument = require("pdfkit");
const prisma = require("./prisma");
const { versParis, dateLongue, euros } = require("./formats");
const { entreprise } = require("./configCoaching");

const ACCENT = "#a21caf"; // accent « femme » du site, assombri pour rester lisible sur papier
const GRIS = "#666666";

function dessinerFacture({ numero, date, commande, reservations }) {
  const vendeur = entreprise();
  const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `Facture ${numero}`, Author: "JayPartners" } });
  const morceaux = [];
  const fini = new Promise((ok, ko) => {
    doc.on("data", (m) => morceaux.push(m));
    doc.on("end", () => ok(Buffer.concat(morceaux)));
    doc.on("error", ko);
  });

  // En-tête : même logo textuel que le site.
  doc.rect(0, 0, doc.page.width, 90).fill("#0a0a0a");
  doc.font("Helvetica-Bold").fontSize(22).fillColor("#ffffff").text("JAY ", 50, 35, { continued: true });
  doc.fillColor("#e879f9").text("PARTNER'S");
  doc.fillColor("#ffffff").fontSize(18).text("FACTURE", 345, 38, { width: 200, align: "right" });

  const bloc = (titre, lignes, x) => {
    doc.font("Helvetica-Bold").fontSize(9).fillColor(ACCENT).text(titre, x, 120, { width: 230 });
    doc.font("Helvetica").fontSize(10).fillColor("#111111");
    for (const ligne of lignes.filter(Boolean)) doc.text(ligne, { width: 230 });
    return doc.y;
  };
  const manquant = "[à compléter]";
  const y1 = bloc(
    "PRESTATAIRE",
    [
      vendeur.nom || manquant,
      vendeur.adresse || manquant,
      `SIRET : ${vendeur.siret || manquant}`,
      vendeur.numeroTva && `N° TVA : ${vendeur.numeroTva}`,
      "jaypartners.coach@gmail.com",
    ],
    50,
  );
  const y2 = bloc(
    "CLIENT",
    [`${commande.prenom} ${commande.nom}`, commande.adresse, commande.email, commande.telephone],
    315,
  );

  let y = Math.max(y1, y2) + 25;
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#111111");
  doc.text(`Facture n° ${numero}`, 50, y).text(`Date d'émission : ${dateLongue(date)}`);
  y = doc.y + 20;

  const ligne = (cellules, gras) => {
    doc.font(gras ? "Helvetica-Bold" : "Helvetica").fontSize(10);
    doc.text(cellules[0], 50, y, { width: 270 });
    const bas = doc.y;
    doc.text(cellules[1], 330, y, { width: 70, align: "right" });
    doc.text(cellules[2], 410, y, { width: 135, align: "right" });
    y = bas + 8;
    doc.moveTo(50, y).lineTo(545, y).lineWidth(0.5).strokeColor("#cccccc").stroke();
    y += 10;
  };
  ligne(["Désignation", "Séances", "Forfait"], true);
  ligne([`Coaching – ${commande.nomOffre}`, String(commande.nombreSeances), euros(commande.montantCentimes)]);

  doc.font("Helvetica").fontSize(9).fillColor(GRIS).text("Dates des séances :", 50, y);
  for (const r of reservations) doc.text(`• ${dateLongue(r.debut)} à ${versParis(r.debut).heure}`);
  y = doc.y + 25;

  const total = (libelle, valeur, gras) => {
    doc.font(gras ? "Helvetica-Bold" : "Helvetica").fontSize(gras ? 12 : 10).fillColor("#111111");
    doc.text(libelle, 280, y, { width: 150 }).text(valeur, 430, y, { width: 115, align: "right" });
    y += gras ? 22 : 17;
  };
  if (vendeur.tauxTva > 0) {
    const ht = Math.round(commande.montantCentimes / (1 + vendeur.tauxTva / 100));
    total("Total HT", euros(ht));
    total(`TVA ${vendeur.tauxTva} %`, euros(commande.montantCentimes - ht));
    total("Total TTC", euros(commande.montantCentimes), true);
  } else {
    total("Montant total", euros(commande.montantCentimes), true);
  }
  total("Montant payé", euros(commande.montantPayeCentimes));
  total("Solde restant", euros(commande.montantCentimes - commande.montantPayeCentimes));
  doc.font("Helvetica-Bold").fontSize(12).fillColor(ACCENT).text("Statut : PAYÉE", 280, y + 4);

  doc.font("Helvetica").fontSize(9).fillColor(GRIS);
  doc.text(`Payée le ${dateLongue(commande.payeLe)} par paiement en ligne (Stripe).`, 50, y + 45, { width: 495 });
  if (vendeur.tva === "franchise") doc.text("TVA non applicable, art. 293 B du CGI.");

  if (!vendeur.complete) {
    doc.save().rotate(-35, { origin: [297, 480] });
    doc.font("Helvetica-Bold").fontSize(70).fillColor("#dc2626").opacity(0.18);
    doc.text("SPÉCIMEN", 60, 440, { width: 475, align: "center" }).restore();
  }
  doc.end();
  return fini;
}

/** Crée la facture d'une commande payée, une seule fois. Numéro et document sont écrits dans la
 *  même transaction : en cas d'erreur, le numéro n'est pas consommé. */
async function creerFacture(commandeId) {
  return prisma.$transaction(async (tx) => {
    const commande = await tx.commande.findUniqueOrThrow({
      where: { id: commandeId },
      include: { facture: { select: { id: true } }, reservations: { orderBy: { debut: "asc" } } },
    });
    if (commande.facture || commande.statut !== "PAYE") return;

    const date = new Date();
    const annee = Number(versParis(date).jour.slice(0, 4));
    // Verrouille la ligne de l'année : deux factures simultanées ne peuvent pas partager un numéro.
    const [{ dernier }] = await tx.$queryRaw`
      INSERT INTO "CompteurFacture" ("annee", "dernier") VALUES (${annee}, 1)
      ON CONFLICT ("annee") DO UPDATE SET "dernier" = "CompteurFacture"."dernier" + 1
      RETURNING "dernier"`;
    const numero = `JP-${annee}-${String(dernier).padStart(4, "0")}`;
    const pdf = await dessinerFacture({ numero, date, commande, reservations: commande.reservations });
    await tx.facture.create({
      data: { commandeId, numero, montantCentimes: commande.montantCentimes, pdf },
    });
  });
}

module.exports = { creerFacture };
