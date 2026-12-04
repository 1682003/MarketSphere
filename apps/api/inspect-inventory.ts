import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  const variants = await prisma.productVariant.findMany({
    where: { product: { status: "ACTIVE" } },
    include: {
      product: { select: { title: true, status: true } },
      inventory: true
    }
  });

  console.log(JSON.stringify(variants.map(v => ({
    product: v.product.title,
    sku: v.sku,
    variantId: v.id,
    price: v.price.toString(),
    quantity: v.inventory?.quantity,
    reserved: v.inventory?.reserved,
    available: (v.inventory?.quantity ?? 0) - (v.inventory?.reserved ?? 0)
  })), null, 2));
}

main().catch(console.error).finally(() => prisma.$disconnect());
