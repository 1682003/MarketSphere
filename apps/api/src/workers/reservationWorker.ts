import { prisma } from "../database";

export async function expireReservations() {
  const now = new Date();

  const expired = await prisma.inventoryReservation.findMany({
    where: {
      status: "ACTIVE",
      expiresAt: { lte: now }
    },
    select: {
      id: true,
      orderId: true,
      variantId: true,
      quantity: true
    },
    take: 100
  });

  let released = 0;

  for (const reservation of expired) {
    try {
      const didRelease = await prisma.$transaction(async (tx) => {
        const changed = await tx.inventoryReservation.updateMany({
          where: {
            id: reservation.id,
            status: "ACTIVE",
            expiresAt: { lte: now }
          },
          data: { status: "EXPIRED" }
        });

        if (changed.count !== 1) return false;

        const inventory = await tx.inventory.updateMany({
          where: {
            variantId: reservation.variantId,
            reserved: { gte: reservation.quantity }
          },
          data: {
            reserved: { decrement: reservation.quantity }
          }
        });

        if (inventory.count !== 1) {
          throw new Error("INVENTORY_RELEASE_FAILED");
        }

        await tx.inventoryMovement.create({
          data: {
            variantId: reservation.variantId,
            type: "RESERVATION_RELEASE",
            reservedDelta: -reservation.quantity,
            reference: `EXPIRED_ORDER:${reservation.orderId}`,
            idempotencyKey: `EXPIRED_RELEASE:${reservation.id}`
          }
        });

        await tx.order.updateMany({
          where: {
            id: reservation.orderId,
            status: "PENDING_PAYMENT"
          },
          data: { status: "CANCELLED" }
        });

        return true;
      });

      if (didRelease) released++;
    } catch (error) {
      console.error("Reservation expiry error:", reservation.id, error);
    }
  }

  if (released > 0) {
    console.log(`Expired reservations released: ${released}`);
  }

  return released;
}
