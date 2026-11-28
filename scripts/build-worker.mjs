// Bundles the background worker and the maintenance scripts for the production image (Dockerfile): one ESM file each
// in dist/scripts/, self-contained, run with plain `node` (no tsx, no sources, no node_modules). The react-server
// condition makes `server-only` an empty module, as `pnpm worker` does with tsx.
import { build } from "esbuild";

await build({
  entryPoints: ["scripts/worker.ts", "scripts/rotate-secrets.ts", "scripts/identity-purge.ts"],
  outdir: "dist/scripts",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  conditions: ["react-server"],
  // Everything is bundled (Prisma's runtime and its query compiler included, as base64): the standalone output has no
  // node_modules for it. pg-native is an optional addon pg never loads unless asked.
  external: ["pg-native"],
  // Some bundled CommonJS dependencies call require().
  banner: { js: "import { createRequire as __sigmaRequire } from 'node:module'; const require = __sigmaRequire(import.meta.url);" },
  logLevel: "warning",
});
console.log("dist/scripts: worker.mjs, rotate-secrets.mjs, identity-purge.mjs");
