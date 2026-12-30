/**
 * Keeps development commands away from the live database.
 *
 *   tsx prisma/guard.ts           stop unless DATABASE_URL is a non-live database
 *   tsx prisma/guard.ts --deploy  last build step: apply pending migrations
 */
import { spawnSync } from "node:child_process";

const LIVE_DATABASE = "designseries";

function databaseUrl(): URL | null {
  if (!process.env.DATABASE_URL) {
    try {
      process.loadEnvFile();
    } catch {
      // No .env file: rely on the real environment.
    }
  }
  return process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
}

function stop(message: string): never {
  console.error(`\n[database guard] ${message}\n`);
  process.exit(1);
}

const url = databaseUrl();
const local = url !== null && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
const live = url !== null && !local && url.pathname.slice(1) === LIVE_DATABASE;

if (!process.argv.includes("--deploy")) {
  if (!url) stop("DATABASE_URL is not set.");
  if (live) stop("DATABASE_URL is the LIVE database. Use the test database for this command.");
} else if (!url) {
  console.log("[database guard] DATABASE_URL is not set; skipping migrations.");
} else if (!live && process.env.VERCEL_ENV === "production") {
  stop("The live site must use the live database. Change DATABASE_URL for Production in Vercel.");
} else if (live && process.env.VERCEL_ENV === "preview") {
  stop("Preview deployments must use the test database. Change DATABASE_URL for Preview in Vercel.");
} else if (live && process.env.VERCEL_ENV !== "production") {
  console.log("[database guard] Not a production deployment; leaving the live database unchanged.");
} else {
  spawnSync("npx prisma migrate resolve --rolled-back 20261230142211_drop_notes_table", {
    stdio: "ignore",
    shell: true,
  });
  const result = spawnSync("npx prisma migrate deploy", { stdio: "inherit", shell: true });
  process.exit(result.status ?? 1);
}
