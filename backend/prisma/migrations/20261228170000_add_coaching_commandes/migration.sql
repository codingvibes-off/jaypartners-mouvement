-- CreateEnum
CREATE TYPE "StatutPaiement" AS ENUM ('EN_ATTENTE', 'PAYE', 'ECHOUE', 'REMBOURSE');

-- CreateEnum
CREATE TYPE "TypeEmail" AS ENUM ('ADMIN_RESERVATION', 'CLIENT_CONFIRMATION', 'ADMIN_CRENEAU_PERDU', 'CLIENT_CRENEAU_PERDU');

-- CreateEnum
CREATE TYPE "StatutEmail" AS ENUM ('A_ENVOYER', 'ENVOYE', 'ECHEC');

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "commandeId" TEXT;

-- CreateTable
CREATE TABLE "Commande" (
    "id" TEXT NOT NULL,
    "jetonAcces" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "offreId" TEXT NOT NULL,
    "prenom" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "telephone" TEXT,
    "adresse" TEXT,
    "nomOffre" TEXT NOT NULL,
    "nombreSeances" INTEGER NOT NULL,
    "montantCentimes" INTEGER NOT NULL,
    "montantPayeCentimes" INTEGER NOT NULL DEFAULT 0,
    "montantRembourseCentimes" INTEGER NOT NULL DEFAULT 0,
    "statut" "StatutPaiement" NOT NULL DEFAULT 'EN_ATTENTE',
    "stripeSessionId" TEXT,
    "stripePaymentIntentId" TEXT,
    "cgvAccepteesLe" TIMESTAMP(3) NOT NULL,
    "expireLe" TIMESTAMP(3) NOT NULL,
    "payeLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Commande_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Facture" (
    "id" TEXT NOT NULL,
    "commandeId" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "montantCentimes" INTEGER NOT NULL,
    "pdf" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Facture_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompteurFacture" (
    "annee" INTEGER NOT NULL,
    "dernier" INTEGER NOT NULL,

    CONSTRAINT "CompteurFacture_pkey" PRIMARY KEY ("annee")
);

-- CreateTable
CREATE TABLE "EmailCommande" (
    "id" TEXT NOT NULL,
    "commandeId" TEXT NOT NULL,
    "type" "TypeEmail" NOT NULL,
    "statut" "StatutEmail" NOT NULL DEFAULT 'A_ENVOYER',
    "tentatives" INTEGER NOT NULL DEFAULT 0,
    "prochainEssai" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "erreur" TEXT,
    "envoyeLe" TIMESTAMP(3),

    CONSTRAINT "EmailCommande_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Commande_jetonAcces_key" ON "Commande"("jetonAcces");

-- CreateIndex
CREATE UNIQUE INDEX "Commande_stripeSessionId_key" ON "Commande"("stripeSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "Commande_stripePaymentIntentId_key" ON "Commande"("stripePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "Facture_commandeId_key" ON "Facture"("commandeId");

-- CreateIndex
CREATE UNIQUE INDEX "Facture_numero_key" ON "Facture"("numero");

-- CreateIndex
CREATE INDEX "EmailCommande_statut_prochainEssai_idx" ON "EmailCommande"("statut", "prochainEssai");

-- CreateIndex
CREATE UNIQUE INDEX "EmailCommande_commandeId_type_key" ON "EmailCommande"("commandeId", "type");

-- CreateIndex
CREATE INDEX "Reservation_commandeId_idx" ON "Reservation"("commandeId");

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_commandeId_fkey" FOREIGN KEY ("commandeId") REFERENCES "Commande"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commande" ADD CONSTRAINT "Commande_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commande" ADD CONSTRAINT "Commande_offreId_fkey" FOREIGN KEY ("offreId") REFERENCES "Offre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_commandeId_fkey" FOREIGN KEY ("commandeId") REFERENCES "Commande"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailCommande" ADD CONSTRAINT "EmailCommande_commandeId_fkey" FOREIGN KEY ("commandeId") REFERENCES "Commande"("id") ON DELETE CASCADE ON UPDATE CASCADE;

