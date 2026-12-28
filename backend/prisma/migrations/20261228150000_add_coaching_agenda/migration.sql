-- CreateEnum
CREATE TYPE "StatutReservation" AS ENUM ('EN_ATTENTE_PAIEMENT', 'CONFIRMEE', 'ANNULEE', 'TERMINEE');

-- CreateTable
CREATE TABLE "Offre" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "nomEn" TEXT,
    "nombreSeances" INTEGER NOT NULL,
    "prixCentimes" INTEGER NOT NULL,
    "stripePriceId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "ordre" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Offre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "prenom" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "telephone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReglageAgenda" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "dureeMin" INTEGER NOT NULL DEFAULT 60,
    "pauseMin" INTEGER NOT NULL DEFAULT 15,
    "delaiMinHeures" INTEGER NOT NULL DEFAULT 24,
    "horizonJours" INTEGER NOT NULL DEFAULT 60,

    CONSTRAINT "ReglageAgenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlageHoraire" (
    "id" TEXT NOT NULL,
    "jour" "JourSemaine" NOT NULL,
    "debutMin" INTEGER NOT NULL,
    "finMin" INTEGER NOT NULL,

    CONSTRAINT "PlageHoraire_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Indisponibilite" (
    "id" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL,
    "fin" TIMESTAMP(3) NOT NULL,
    "motif" TEXT,

    CONSTRAINT "Indisponibilite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL,
    "fin" TIMESTAMP(3) NOT NULL,
    "statut" "StatutReservation" NOT NULL DEFAULT 'EN_ATTENTE_PAIEMENT',
    "expireLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Client_email_key" ON "Client"("email");

-- CreateIndex
CREATE INDEX "Reservation_debut_idx" ON "Reservation"("debut");

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Anti double réservation : garanti par la base, même si deux demandes arrivent en même temps.
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_fin_apres_debut" CHECK ("fin" > "debut");
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_sans_chevauchement"
  EXCLUDE USING gist (tsrange("debut", "fin") WITH &&)
  WHERE ("statut" IN ('EN_ATTENTE_PAIEMENT', 'CONFIRMEE'));

-- Offres commerciales (données de référence, nécessaires dans tous les environnements).
INSERT INTO "Offre" ("id", "nom", "nomEn", "nombreSeances", "prixCentimes", "ordre") VALUES
  ('decouvrir-ton-potentiel', 'Découvrir ton potentiel', 'Discover your potential', 1, 6000, 1),
  ('pratique-ta-discipline', 'Pratique ta discipline', 'Practise your discipline', 2, 9000, 2),
  ('transforme-ton-quotidien', 'Transforme ton quotidien', 'Transform your everyday life', 4, 18000, 3);

INSERT INTO "ReglageAgenda" ("id") VALUES (1);
