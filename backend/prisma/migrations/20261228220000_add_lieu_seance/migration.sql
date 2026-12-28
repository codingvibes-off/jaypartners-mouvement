-- CreateEnum
CREATE TYPE "LieuSeance" AS ENUM ('FITNESS_PARK', 'DOMICILE');

-- AlterTable
ALTER TABLE "Commande" ADD COLUMN     "adresseSeance" TEXT,
ADD COLUMN     "lieu" "LieuSeance";

