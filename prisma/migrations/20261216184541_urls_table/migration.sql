/*
  Warnings:

  - You are about to drop the `service_meta` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropTable
DROP TABLE "service_meta";

-- CreateTable
CREATE TABLE "urls" (
    "short_code" VARCHAR(32) NOT NULL,
    "long_url" VARCHAR(2048) NOT NULL,
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "urls_pkey" PRIMARY KEY ("short_code")
);
