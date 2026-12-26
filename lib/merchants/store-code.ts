import "server-only";
import { prisma, type TxClient } from "@/lib/db";

/**
 * Store codes: what customers send after START. A code follows the store's
 * name. Codes it had before stay its own for good, so QR codes and links
 * customers already have keep working and never open someone else's store.
 */

type Db = TxClient | typeof prisma;

/** The code for a name. Only A-Z and 0-9: the chat understands nothing else. */
export function codeFromName(name: string): string {
  const code = name
    .normalize("NFKD")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 18);
  return code.length >= 2 ? code : "STORE";
}

/** True when a link name or code is in use, or was used by a renamed store. */
export async function isStoreIdentityTaken(slug: string, storeCode: string): Promise<boolean> {
  const [store, alias] = await Promise.all([
    prisma.merchant.findFirst({
      where: { OR: [{ slug }, { storeCode }] },
      select: { id: true },
    }),
    prisma.storeCodeAlias.findUnique({ where: { code: storeCode }, select: { code: true } }),
  ]);
  return Boolean(store ?? alias);
}

/** The open store for a code a customer sent, whether current or old. */
export async function findActiveStoreByCode(typed: string) {
  const code = typed.replace(/-/g, "").toUpperCase();
  const current = await prisma.merchant.findFirst({ where: { storeCode: code, active: true } });
  if (current) return current;
  const alias = await prisma.storeCodeAlias.findUnique({
    where: { code },
    include: { merchant: true },
  });
  return alias?.merchant.active ? alias.merchant : null;
}

/** Any fixed number: makes renames pick their codes one at a time. */
const RENAME_LOCK = 7_240_114;

/** Gives a store the code for its new name and keeps the old one working. */
export async function changeStoreCode(
  tx: TxClient,
  store: { id: string; storeCode: string },
  name: string
): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${RENAME_LOCK}::bigint)`;
  const code = await freeCodeFor(tx, store.id, codeFromName(name));
  if (code === store.storeCode) return code;
  // Going back to an earlier name takes its code out of the old ones.
  await tx.storeCodeAlias.deleteMany({ where: { code, merchantId: store.id } });
  await tx.storeCodeAlias.upsert({
    where: { code: store.storeCode },
    update: {},
    create: { code: store.storeCode, merchantId: store.id },
  });
  await tx.merchant.update({ where: { id: store.id }, data: { storeCode: code } });
  return code;
}

/** The first of NAME, NAME2, NAME3… that is free or already this store's. */
async function freeCodeFor(db: Db, storeId: string, base: string): Promise<string> {
  for (let i = 1; i <= 200; i++) {
    const code = i === 1 ? base : `${base}${i}`;
    const [store, alias] = await Promise.all([
      db.merchant.findUnique({ where: { storeCode: code }, select: { id: true } }),
      db.storeCodeAlias.findUnique({ where: { code }, select: { merchantId: true } }),
    ]);
    if ((store?.id ?? storeId) === storeId && (alias?.merchantId ?? storeId) === storeId) return code;
  }
  throw new Error("Could not find a free store code");
}
