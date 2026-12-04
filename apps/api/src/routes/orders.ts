import { Router, Response } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../database";
import { authenticate, AuthRequest } from "../middleware/auth";

const router = Router();

const checkoutSchema = z.object({
  idempotencyKey: z.string().min(8).max(100),
  items: z.array(
    z.object({
      variantId: z.string().uuid(),
      quantity: z.number().int().min(1).max(100)
    })
  ).min(1).max(50)
});

router.post(
  "/checkout",
  authenticate,
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = checkoutSchema.safeParse(req.body);

      if (!parsed.success) {
        return res.status(400).json({
          error: "Invalid checkout request",
          details: parsed.error.flatten()
        });
      }

      const userId = req.user!.id;
      const { idempotencyKey, items } = parsed.data;

      const existing = await prisma.order.findUnique({
        where: { idempotencyKey },
        include: { items: true, reservations: true }
      });

      if (existing) {
        if (existing.userId !== userId) {
          return res.status(409).json({
            error: "Idempotency key already used"
          });
        }

        return res.status(200).json({
          message: "Existing checkout returned",
          order: existing
        });
      }

      const quantities = new Map<string, number>();

      for (const item of items) {
        quantities.set(
          item.variantId,
          (quantities.get(item.variantId) ?? 0) + item.quantity
        );
      }

      const order = await prisma.$transaction(async (tx) => {
        const variantIds = [...quantities.keys()];

        const variants = await tx.productVariant.findMany({
          where: {
            id: { in: variantIds },
            product: { status: "ACTIVE" }
          },
          include: { product: true }
        });

        if (variants.length !== variantIds.length) {
          throw new Error("PRODUCT_UNAVAILABLE");
        }

        const orderItems: {
          variantId: string;
          productTitle: string;
          sku: string;
          unitPrice: Prisma.Decimal;
          quantity: number;
        }[] = [];

        let total = new Prisma.Decimal(0);

        for (const variant of variants) {
          const quantity = quantities.get(variant.id)!;

          const updated = await tx.$executeRaw`
            UPDATE "Inventory"
            SET "reserved" = "reserved" + ${quantity},
                "updatedAt" = NOW()
            WHERE "variantId" = ${variant.id}::uuid
              AND "quantity" - "reserved" >= ${quantity}
          `;

          if (updated !== 1) {
            throw new Error("INSUFFICIENT_STOCK");
          }

          total = total.plus(variant.price.mul(quantity));

          orderItems.push({
            variantId: variant.id,
            productTitle: variant.product.title,
            sku: variant.sku,
            unitPrice: variant.price,
            quantity
          });
        }

        const createdOrder = await tx.order.create({
          data: {
            userId,
            total,
            idempotencyKey,
            status: "PENDING_PAYMENT",
            items: { create: orderItems },
            reservations: {
              create: variantIds.map((variantId) => ({
                variantId,
                quantity: quantities.get(variantId)!,
                expiresAt: new Date(Date.now() + 15 * 60 * 1000),
                status: "ACTIVE"
              }))
            }
          },
          include: {
            items: true,
            reservations: true
          }
        });

        await tx.inventoryMovement.createMany({
          data: createdOrder.reservations.map((reservation) => ({
            variantId: reservation.variantId,
            type: "RESERVATION" as const,
            reservedDelta: reservation.quantity,
            reference: `ORDER:${createdOrder.id}`,
            idempotencyKey: `RESERVE:${reservation.id}`,
            actorId: userId
          }))
        });

        return createdOrder;
      });

      return res.status(201).json({
        message: "Inventory reserved. Payment is pending.",
        order
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === "INSUFFICIENT_STOCK") {
          return res.status(409).json({ error: "Insufficient stock" });
        }

        if (error.message === "PRODUCT_UNAVAILABLE") {
          return res.status(400).json({ error: "Product unavailable" });
        }
      }

      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const existing = await prisma.order.findUnique({
          where: { idempotencyKey: req.body?.idempotencyKey },
          include: { items: true, reservations: true }
        });

        if (existing && existing.userId === req.user?.id) {
          return res.status(200).json({
            message: "Existing checkout returned",
            order: existing
          });
        }

        return res.status(409).json({ error: "Duplicate checkout request" });
      }

      console.error("Checkout error:", error);
      return res.status(500).json({ error: "Checkout failed" });
    }
  }
);

router.get(
  "/mine",
  authenticate,
  async (req: AuthRequest, res: Response) => {
    try {
      const orders = await prisma.order.findMany({
        where: { userId: req.user!.id },
        include: {
          items: true,
          reservations: true,
          payment: true
        },
        orderBy: { createdAt: "desc" }
      });

      return res.json({ orders });
    } catch (error) {
      console.error("Order history error:", error);
      return res.status(500).json({ error: "Could not fetch orders" });
    }
  }
);

export default router;
