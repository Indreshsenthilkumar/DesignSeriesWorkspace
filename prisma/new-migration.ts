/**
 * Writes a migration for the changes made in schema.prisma and applies it to the test database.
 *
 *   npm run db:migrate -- add_user_nickname
 *
 * It compares schema.prisma with the test database. (`prisma migrate dev` needs to create extra
 * databases, which the shared test login is not allowed to do.)
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

function prisma(args: string, capture: boolean): string {
  const result = spawnSync(`npx prisma ${args}`, {
    shell: true,
    encoding: "utf8",
    stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
  return result.stdout ?? "";
}

const name = process.argv[2];
if (!name || !/^[a-z0-9_]+$/.test(name)) {
  console.error("Give the change a short name, for example: npm run db:migrate -- add_user_nickname");
  process.exit(1);
}

const schema = "prisma/schema.prisma";
prisma("migrate deploy", false); // start from everything already committed
const sql = prisma(
  `migrate diff --from-schema-datasource ${schema} --to-schema-datamodel ${schema} --script`,
  true
);
if (!/^\s*(CREATE|ALTER|DROP)/im.test(sql)) {
  console.log("schema.prisma has no changes to migrate.");
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
const folder = `prisma/migrations/${stamp}_${name}`;
mkdirSync(folder);
writeFileSync(`${folder}/migration.sql`, sql);
console.log(`\nWrote ${folder}/migration.sql`);
if (/\bDROP\b/i.test(sql)) {
  console.log("It contains DROP, which deletes data. Read it carefully, then run: npx prisma migrate deploy");
  process.exit(0);
}
prisma("migrate deploy", false);
console.log("Applied to the test database. Commit the new folder together with schema.prisma.");
