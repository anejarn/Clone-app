/**
 * `pnpm diagnostic`: checks a local install step by step (Node, .env, Postgres, migrations, demo accounts, the running
 * site) and prints, in French, what to do for each problem. Reads only: it never changes the database or the files.
 */
import "dotenv/config";
import { existsSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { Client } from "pg";

let problems = 0;
const ok = (msg: string) => console.log(`  OK   ${msg}`);
const fail = (msg: string, fix: string) => {
  problems++;
  console.log(`  ✗    ${msg}\n       → ${fix.replace(/\n/g, "\n         ")}`);
};

async function main() {
  console.log("\nDiagnostic de l'installation Sigma\n");

  const major = Number(process.versions.node.split(".")[0]);
  if (major >= 22) ok(`Node ${process.versions.node}`);
  else fail(`Node ${process.versions.node} est trop ancien`, "Installez Node 22 ou plus récent depuis https://nodejs.org (version LTS).");

  // Morocco is UTC+0 for good since 20/09/2026 (decree 2.26.530): an older Node (tzdata before 2026e) shows every
  // time in Marrakech an hour late.
  const offset = new Intl.DateTimeFormat("en", { timeZone: "Africa/Casablanca", timeZoneName: "longOffset" })
    .formatToParts(new Date("2026-12-15T12:00:00Z"))
    .find((p) => p.type === "timeZoneName")?.value;
  if (offset === "GMT" || offset === "GMT+00:00") ok("Heure du Maroc à jour (GMT depuis le 20/09/2026)");
  else fail(`Votre Node a des données horaires anciennes (Maroc en ${offset ?? "?"})`, "Le Maroc est en GMT depuis le 20/09/2026 : installez la dernière version LTS de Node depuis https://nodejs.org.");

  try {
    const branch = execSync("git rev-parse --abbrev-ref HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    if (branch === "sigma/v1") ok("Branche sigma/v1");
    else fail(`Vous êtes sur la branche « ${branch} »`, "git checkout sigma/v1\ngit pull\npuis : pnpm install, pnpm db:deploy, pnpm db:seed");
  } catch {
    // Not a git checkout (e.g. a downloaded zip): nothing to check.
  }

  if (!existsSync(".env")) {
    fail("Le fichier .env n'existe pas", "Copiez .env.example en .env (même dossier), puis relancez pnpm diagnostic.");
    return;
  }
  ok("Fichier .env présent");

  const url = process.env.DATABASE_URL;
  if (!url) {
    fail("DATABASE_URL est vide dans .env", 'Remettez la ligne de .env.example : DATABASE_URL="postgresql://sigma:sigma@localhost:5432/sigma?schema=public"');
    return;
  }
  const site = process.env.BETTER_AUTH_URL || "http://localhost:3000";
  if (!process.env.BETTER_AUTH_SECRET) {
    // Not blocking on a test computer (a development secret is used), required on a real server.
    console.log(`  !    BETTER_AUTH_SECRET est vide dans .env (pas bloquant pour tester)\n       → Mettez une longue phrase au hasard entre les guillemets, par exemple BETTER_AUTH_SECRET="sigma-test-cle-secrete-2026-marrakech".`);
  } else ok("BETTER_AUTH_SECRET renseigné");

  const client = new Client({ connectionString: url.replace(/\?schema=.*$/, ""), connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    ok("Connexion à la base de données");
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === "ECONNREFUSED" || err.code === "ETIMEDOUT" || err.code === "ENOTFOUND") {
      fail("La base de données ne répond pas", "Ouvrez Docker Desktop et attendez qu'il soit prêt, puis tapez : docker compose up -d");
    } else if (err.code === "28P01" || err.code === "28000") {
      fail(
        "La base refuse le mot de passe : elle a été créée avec un autre utilisateur (ancienne version)",
        "Supprimez la base de démonstration et recréez-la (efface seulement les données de test) :\ndocker compose down -v\ndocker compose up -d\npnpm db:deploy\npnpm db:seed",
      );
    } else if (err.code === "3D000") {
      fail("La base « sigma » n'existe pas", "docker compose down -v\ndocker compose up -d\npnpm db:deploy\npnpm db:seed");
    } else {
      fail(`Connexion à la base impossible (${err.code ?? err.message})`, "Copiez ce message à l'équipe technique.");
    }
    return;
  }

  try {
    const expected = readdirSync("prisma/migrations", { withFileTypes: true }).filter((d) => d.isDirectory()).length;
    const applied = await client
      .query("SELECT count(*)::int AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL")
      .then((r) => r.rows[0].n as number)
      .catch(() => 0);
    if (applied >= expected) ok(`Base à jour (${applied} migrations)`);
    else {
      fail(`Base pas à jour (${applied} migrations sur ${expected})`, "pnpm db:deploy\npnpm db:seed");
      return;
    }

    const demo = await client.query(`SELECT count(*)::int AS n FROM users WHERE email LIKE '%@demo.sigma.test'`).then((r) => r.rows[0].n as number);
    if (demo > 0) ok(`Comptes de démonstration présents (${demo})`);
    else fail("Aucun compte de démonstration", "pnpm db:seed");
  } finally {
    await client.end();
  }

  try {
    const res = await fetch(`${site}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: site },
      body: JSON.stringify({ email: "hassan.benjelloun@demo.sigma.test", password: "sigma-demo-2026" }),
    });
    if (res.ok) ok(`Connexion de test réussie sur ${site}`);
    else if (res.status === 429) fail("Trop d'essais de connexion", "Attendez une minute puis réessayez.");
    else fail(`La connexion de test échoue sur ${site} (erreur ${res.status})`, "Regardez les lignes rouges dans le terminal de pnpm dev et copiez-les à l'équipe technique.");
  } catch {
    fail(`Le site ne répond pas sur ${site}`, "Lancez pnpm dev dans un autre terminal, attendez « Ready », puis relancez pnpm diagnostic.\nSi pnpm dev s'arrête tout seul après un message, relancez-le une seconde fois.");
  }
}

main()
  .catch((e) => fail(`Erreur inattendue : ${(e as Error).message}`, "Copiez ce message à l'équipe technique."))
  .finally(() => {
    console.log(problems ? `\n${problems} problème(s) à corriger (voir les flèches ci-dessus).\n` : "\nTout est en ordre : ouvrez le site et connectez-vous.\n");
    process.exitCode = problems ? 1 : 0;
  });
