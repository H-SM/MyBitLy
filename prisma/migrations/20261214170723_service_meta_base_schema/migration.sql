-- CreateTable
CREATE TABLE "service_meta" (
    "key" VARCHAR(100) NOT NULL,
    "value" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_meta_pkey" PRIMARY KEY ("key")
);

