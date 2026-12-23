import { PrismaClient } from "@prisma/client";

function makePrismaClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    // The defaults (2s to get a connection, 5s to finish) drop saves when many
    // students scan or submit at the same moment. Wait instead of failing.
    transactionOptions: { maxWait: 15_000, timeout: 20_000 },
  });
}

type ExtendedPrismaClient = ReturnType<typeof makePrismaClient>;

const globalForPrisma = globalThis as unknown as {
  prisma?: ExtendedPrismaClient;
};

export const prisma = globalForPrisma.prisma ?? makePrismaClient();

globalForPrisma.prisma = prisma;

export default prisma;
