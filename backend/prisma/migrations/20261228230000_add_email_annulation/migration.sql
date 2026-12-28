-- AlterEnum
ALTER TYPE "TypeEmail" ADD VALUE 'CLIENT_SEANCE_ANNULEE';

-- AlterTable
ALTER TABLE "EmailCommande" ADD COLUMN     "reservationId" TEXT,
ALTER COLUMN "commandeId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "EmailCommande_reservationId_type_key" ON "EmailCommande"("reservationId", "type");

-- AddForeignKey
ALTER TABLE "EmailCommande" ADD CONSTRAINT "EmailCommande_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

