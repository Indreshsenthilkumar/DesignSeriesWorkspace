/**
 * Copies every row from one Postgres database to another (for example Neon -> Azure).
 *
 *   SOURCE_DATABASE_URL  database to read from (never written to)
 *   DATABASE_URL         database to copy into; must already have the schema and be empty
 *
 * Run with `npm run db:copy`. The source is read from one consistent snapshot, so it can stay
 * online, but rows written after the copy starts are not copied. Stop writes for a final copy.
 */
import { Prisma, PrismaClient } from "@prisma/client";

type Row = Record<string, unknown>;
type Delegate = {
  count(): Promise<number>;
  findMany(args: { orderBy: Row[]; skip: number; take: number }): Promise<Row[]>;
  createMany(args: { data: Row[] }): Promise<{ count: number }>;
};
type Model = (typeof Prisma.dmmf.datamodel.models)[number];

/** Parents before children, so foreign keys always resolve. */
function inDependencyOrder(models: readonly Model[]): Model[] {
  const pending = [...models];
  const done = new Set<string>();
  const ordered: Model[] = [];
  while (pending.length > 0) {
    const index = pending.findIndex((model) =>
      model.fields.every(
        (f) => !f.relationFromFields?.length || f.type === model.name || done.has(f.type)
      )
    );
    if (index === -1) throw new Error("Circular relation between: " + pending.map((m) => m.name));
    const [next] = pending.splice(index, 1);
    done.add(next.name);
    ordered.push(next);
  }
  return ordered;
}

function uniqueOrder(model: Model): Row[] {
  const id = model.fields.find((f) => f.isId)?.name;
  const keys = id ? [id] : model.primaryKey?.fields;
  if (!keys?.length) throw new Error(`${model.name} has no primary key to page by`);
  return keys.map((key) => ({ [key]: "asc" }));
}

function delegate(client: PrismaClient | Prisma.TransactionClient, model: Model): Delegate {
  const key = model.name[0].toLowerCase() + model.name.slice(1);
  return (client as unknown as Record<string, Delegate>)[key];
}

async function copyAll(
  models: Model[],
  source: Prisma.TransactionClient,
  target: Prisma.TransactionClient
) {
  for (const model of models) {
    const orderBy = uniqueOrder(model);
    // File contents are stored in the database; keep those batches small.
    const take = model.fields.some((f) => f.type === "Bytes") ? 5 : 500;
    let copied = 0;
    for (;;) {
      const rows = await delegate(source, model).findMany({ orderBy, skip: copied, take });
      if (rows.length === 0) break;
      await delegate(target, model).createMany({ data: rows });
      copied += rows.length;
    }
    const expected = await delegate(source, model).count();
    if (copied !== expected) {
      throw new Error(`${model.name}: copied ${copied} of ${expected} rows.`);
    }
    console.log(`  ${model.name}: ${copied}`);
  }
}

async function main() {
  const sourceUrl = process.env.SOURCE_DATABASE_URL;
  const targetUrl = process.env.DATABASE_URL;
  if (!sourceUrl || !targetUrl) throw new Error("Set SOURCE_DATABASE_URL and DATABASE_URL.");

  const from = new URL(sourceUrl);
  const to = new URL(targetUrl);
  if (from.host === to.host && from.pathname === to.pathname) {
    throw new Error("SOURCE_DATABASE_URL and DATABASE_URL are the same database.");
  }
  console.log(`Copying ${from.host}${from.pathname} -> ${to.host}${to.pathname}`);

  const source = new PrismaClient({ datasourceUrl: sourceUrl });
  const target = new PrismaClient({ datasourceUrl: targetUrl });
  try {
    const models = inDependencyOrder(Prisma.dmmf.datamodel.models);

    for (const model of models) {
      if ((await delegate(target, model).count()) > 0) {
        throw new Error(`Target table ${model.name} already has rows. Nothing was copied.`);
      }
    }

    // One transaction: a failure part-way leaves the target empty, so it is safe to re-run.
    const limits = { maxWait: 30_000, timeout: 60 * 60_000 };
    await source.$transaction(
      async (snapshot) => {
        await snapshot.$executeRaw`SET TRANSACTION READ ONLY`;
        await target.$transaction((tx) => copyAll(models, snapshot, tx), limits);
      },
      { ...limits, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
    );
    console.log("Done. Row counts match for every table.");
  } finally {
    await Promise.all([source.$disconnect(), target.$disconnect()]);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
