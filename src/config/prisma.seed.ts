/**
 * Prisma seed entrypoint — wired up via the "prisma.seed" field in package.json
 * and run by `yarn db:seed` (which `yarn migrate:deploy` calls after migrating).
 *
 * Intentionally a no-op for now: the schema carries no models yet. Add seeding
 * here as models land, e.g.
 *
 *   import { PrismaClient } from '@prisma/client';
 *   const prisma = new PrismaClient();
 *   async function main() { ... }
 *   main()
 *     .catch(e => console.error(e))
 *     .finally(async () => { await prisma.$disconnect(); });
 */
