import dotenv from "dotenv";
import path from "path";

dotenv.config({
  path: path.resolve(process.cwd(), "../../.env")
});

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const order = await prisma.order.findFirst({
    where: {
      status: "PENDING_PAYMENT",
      reservations: {
        some: { status: "ACTIVE" }
      }
    },
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { email: true } },
      reservations: true,
      payment: true
    }
  });

  if (!order) {
    console.log("NO_ACTIVE_PENDING_ORDER");
    return;
  }

  console.log(JSON.stringify({
    orderId: order.id,
    userEmail: order.user.email,
    status: order.status,
    total: order.total.toString(),
    paymentExists: Boolean(order.payment),
    reservations: order.reservations.map(r => ({
      status: r.status,
      quantity: r.quantity,
      expiresAt: r.expiresAt
    }))
  }, null, 2));
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
