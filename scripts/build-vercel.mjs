/* eslint-disable no-console */
/**
 * Produces a ready-to-deploy Vercel artifact using the Build Output API v3.
 *
 * Why this exists: the default Vercel flow ships source and builds it on
 * Vercel's infrastructure. This script instead compiles locally and emits a
 * finished `.vercel/output/` tree, which `vercel deploy --prebuilt` uploads
 * as-is. Nothing is compiled server-side, so what runs in production is byte
 * for byte what CI typechecked and tested, and a deploy needs no GitHub
 * integration on the Vercel side - only a token.
 *
 * Layout produced:
 *
 *   .vercel/output/
 *   |-- config.json                    routing table
 *   `-- functions/index.func/          one serverless function, all traffic
 *       |-- .vc-config.json            runtime + handler declaration
 *       |-- index.js                   entry: unwraps the compiled Express app
 *       |-- package.json               pins CommonJS resolution
 *       |-- dist/                      compiled TypeScript (src/ + api/ + docs/)
 *       `-- node_modules/              production dependency closure only
 *
 * Usage: yarn build:vercel   (runs the Prisma generate + tsc build first)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const OUTPUT_DIR = path.join(ROOT, '.vercel', 'output');
const FUNC_DIR = path.join(OUTPUT_DIR, 'functions', 'index.func');

/**
 * Packages the function must never carry.
 *
 * `@google-cloud/logging-winston` drags google-gax and the whole GRPC stack in
 * for a transport this deployment does not use: `src/config/logger` only
 * requires it when PROJECT_ID is set and the process is not on Vercel, and that
 * require sits behind a try/catch, so omitting it is safe rather than merely
 * convenient. Everything else here is dev tooling that this repo happens to
 * declare under `dependencies` rather than `devDependencies`; see the note in
 * package.json.
 */
const EXCLUDED_PACKAGES = new Set([
  '@google-cloud/logging-winston',
  // Prisma's CLI - only `@prisma/client` is needed at runtime.
  'prisma',
]);

const log = message => console.log(`  ${message}`);

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/**
 * Walks the production dependency graph.
 *
 * Copying node_modules wholesale would drag in jest, typescript and every
 * eslint plugin. Resolving the closure from package.json instead keeps the
 * function to what actually runs. Each package directory is copied whole, so
 * any nested node_modules a package carries comes along automatically.
 */
const resolveProductionClosure = rootPackageJson => {
  const closure = new Set();
  const queue = Object.keys(rootPackageJson.dependencies ?? {});

  while (queue.length > 0) {
    const name = queue.shift();
    if (closure.has(name) || EXCLUDED_PACKAGES.has(name)) continue;

    const packageDir = path.join(ROOT, 'node_modules', name);
    const manifest = path.join(packageDir, 'package.json');

    if (!fs.existsSync(manifest)) {
      // An optional or platform-specific dependency that yarn did not install.
      log(`skipped (not installed): ${name}`);
      continue;
    }

    closure.add(name);

    const pkg = readJson(manifest);
    queue.push(...Object.keys(pkg.dependencies ?? {}));
  }

  return [...closure].sort();
};

const copyDir = (from, to) => {
  fs.cpSync(from, to, { recursive: true, dereference: true });
};

/**
 * Copies the generated Prisma client and prunes its query engines.
 *
 * `prisma generate` writes the client to node_modules/.prisma/client, which no
 * package.json lists as a dependency, so the closure walk above cannot find it
 * - without this the function throws "@prisma/client did not initialize yet" on
 * the first query. The generated directory also carries one query-engine binary
 * per target in prisma/schema.prisma (~15-20 MB each); Vercel's Node runtime
 * only ever loads the rhel-openssl-3.0.x one, and the rest would be most of the
 * 250 MB budget spent on binaries that cannot run there.
 */
const VERCEL_QUERY_ENGINE = 'rhel-openssl-3.0.x';

const copyPrismaClient = () => {
  const generatedDir = path.join(ROOT, 'node_modules', '.prisma', 'client');

  if (!fs.existsSync(generatedDir)) {
    console.error('node_modules/.prisma/client is missing. Run `yarn db:generate` first.');
    process.exit(1);
  }

  const target = path.join(FUNC_DIR, 'node_modules', '.prisma', 'client');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  copyDir(generatedDir, target);

  const engines = fs
    .readdirSync(target)
    .filter(name => name.startsWith('libquery_engine') || name.startsWith('query_engine'));

  const kept = engines.filter(name => name.includes(VERCEL_QUERY_ENGINE));

  for (const name of engines) {
    if (!kept.includes(name)) fs.rmSync(path.join(target, name), { force: true });
  }

  if (kept.length === 0) {
    console.error(
      `\nNo ${VERCEL_QUERY_ENGINE} query engine in the generated client.\n` +
        `Add it to generator.client.binaryTargets in prisma/schema.prisma and re-run \`yarn db:generate\`.\n` +
        `Found instead: ${engines.join(', ') || '(none)'}`
    );
    process.exit(1);
  }

  log(`copied .prisma/client (engine: ${kept.join(', ')}, dropped ${engines.length - kept.length})`);
};

const build = () => {
  console.log('\nBuilding Vercel output (Build Output API v3)\n');

  const distDir = path.join(ROOT, 'dist');
  if (!fs.existsSync(path.join(distDir, 'api', 'index.js'))) {
    console.error('dist/api/index.js is missing. Run `yarn build` first.');
    process.exit(1);
  }

  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(FUNC_DIR, { recursive: true });

  // Every path is handled by the one function; Express owns the routing.
  fs.writeFileSync(
    path.join(OUTPUT_DIR, 'config.json'),
    `${JSON.stringify(
      {
        version: 3,
        routes: [{ src: '/(.*)', dest: '/index' }],
      },
      null,
      2
    )}\n`
  );
  log('wrote config.json');

  fs.writeFileSync(
    path.join(FUNC_DIR, '.vc-config.json'),
    `${JSON.stringify(
      {
        // Must stay in step with .nvmrc and package.json engines: several
        // @firebase/* packages that firebase-admin depends on declare
        // node >=24.12.0, so a nodejs22.x function would run code built
        // against a runtime its own dependencies refuse.
        runtime: 'nodejs24.x',
        handler: 'index.js',
        launcherType: 'Nodejs',
        // Vercel's Node launcher hands the export a raw (req, res) pair, which
        // is exactly an Express app's call signature.
        shouldAddHelpers: true,
        supportsResponseStreaming: false,
        maxDuration: 60,
        memory: 1024,
      },
      null,
      2
    )}\n`
  );
  log('wrote .vc-config.json');

  // tsc with esModuleInterop compiles `export default app` to `exports.default`,
  // so the entry has to unwrap it before Vercel invokes it.
  fs.writeFileSync(
    path.join(FUNC_DIR, 'index.js'),
    [
      "'use strict';",
      '',
      '// Generated by scripts/build-vercel.mjs - do not edit.',
      "const mod = require('./dist/api/index.js');",
      '',
      'module.exports = mod.default || mod;',
      '',
    ].join('\n')
  );
  log('wrote index.js entry');

  fs.writeFileSync(
    path.join(FUNC_DIR, 'package.json'),
    `${JSON.stringify({ name: 'mybitly-func', private: true, type: 'commonjs' }, null, 2)}\n`
  );

  copyDir(distDir, path.join(FUNC_DIR, 'dist'));
  log('copied dist/');

  const rootPackageJson = readJson(path.join(ROOT, 'package.json'));
  const closure = resolveProductionClosure(rootPackageJson);

  const targetModules = path.join(FUNC_DIR, 'node_modules');
  fs.mkdirSync(targetModules, { recursive: true });

  for (const name of closure) {
    const target = path.join(targetModules, name);
    // Scoped packages need their @scope directory created first.
    fs.mkdirSync(path.dirname(target), { recursive: true });
    copyDir(path.join(ROOT, 'node_modules', name), target);
  }
  log(`copied ${closure.length} production packages`);

  copyPrismaClient();

  const bytes = fs
    .readdirSync(FUNC_DIR, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .reduce((total, entry) => total + fs.statSync(path.join(entry.parentPath ?? entry.path, entry.name)).size, 0);

  const megabytes = (bytes / 1024 / 1024).toFixed(1);
  log(`function size: ${megabytes} MB (Vercel limit: 250 MB unzipped)`);

  if (bytes > 250 * 1024 * 1024) {
    console.error('\nFunction exceeds the Vercel size limit. Trim dependencies before deploying.');
    process.exit(1);
  }

  console.log('\nOutput ready at .vercel/output');
  console.log('Deploy it with:  vercel deploy --prebuilt --prod\n');
};

build();
