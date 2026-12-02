// `pnpm local` : le site en mode rapide (`next start`, après `pnpm build`) sur un ordinateur de test.
// `next start` tourne en NODE_ENV=production, où l'application refuse de chiffrer sans vraies clés. Les données de
// démonstration (`pnpm db:seed`) sont chiffrées avec les clés publiques de développement : ce script fournit ces
// mêmes clés, et autorise les simulations (IA, paiement), uniquement pour une adresse locale.
// JAMAIS sur un vrai serveur : il s'arrête si BETTER_AUTH_URL n'est pas une adresse locale.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

/** Valeurs non vides du fichier .env (lecture simple : NOM=valeur, guillemets facultatifs). */
function readEnvFile() {
  const out = {};
  if (!existsSync(".env")) return out;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    const value = m[2].replace(/^(["'])(.*)\1$/, "$2");
    if (value) out[m[1]] = value;
  }
  return out;
}

const file = readEnvFile();
const get = (name) => process.env[name]?.trim() || file[name];

const url = get("BETTER_AUTH_URL") ?? "http://localhost:3000";
let host = "";
try {
  host = new URL(url).hostname;
} catch {
  // Adresse illisible : refusée ci-dessous.
}
const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
if (!local) {
  console.error(`pnpm local est réservé aux tests sur un ordinateur : BETTER_AUTH_URL (${url}) n'est pas une adresse locale.`);
  process.exit(1);
}
if (!existsSync(".next/BUILD_ID")) {
  console.error("Le site n'est pas encore construit : lancez d'abord « pnpm build », puis « pnpm local ».");
  process.exit(1);
}

// Les mêmes clés publiques que le mode développement (lib/secrets/access-codes.ts et identity.ts, `devSeed`).
const devKey = (seed) => createHash("sha256").update(seed).digest("base64");
const env = { ...process.env };
if (!get("ACCESS_CODES_KEY")) env.ACCESS_CODES_KEY = devKey("sigma-development-access-codes-key (not secret)");
if (!get("IDENTITY_DOCS_KEY")) env.IDENTITY_DOCS_KEY = devKey("sigma-development-identity-docs-key (not secret)");
env.AI_ALLOW_MOCK = "1";
env.PAYMENTS_ALLOW_SIMULATED = "1";
if (!get("BETTER_AUTH_TRUSTED_ORIGINS")) env.BETTER_AUTH_TRUSTED_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000";

console.log("Sigma — mode test local (clés de démonstration, simulations autorisées). Ne jamais utiliser sur un vrai serveur.");
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [next, "start", ...process.argv.slice(2)], { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 0));
