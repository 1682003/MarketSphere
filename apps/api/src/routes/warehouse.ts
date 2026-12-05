import { Router, Response } from "express";
import { Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../database";
import { authenticate, authorize, AuthRequest } from "../middleware/auth";

const router = Router();

router.use(authenticate);
router.use(authorize(Role.WAREHOUSE, Role.ADMIN));

// Inventory overview
router.get("/inventory", async (_req, res: Response, next) => {
  try {
    const inventory = await prisma.inventory.findMany({
      include: {
        variant: {
          include: {
            product: {
              select: {
                id: true,
                title: true,
                sellerId: true,
                status: true
              }
            }
          }
        }
      },
      orderBy: { updatedAt: "desc" },
      take: 200
    });

    return res.json({
      inventory: inventory.map((item) => ({
        id: item.id,
        variantId: item.variantId,
        sku: item.variant.sku,
        variantName: item.variant.name,
        productId: item.variant.product.id,
        productTitle: item.variant.product.title,
        productStatus: item.variant.product.status,
        sellerId: item.variant.product.sellerId,
        quantity: item.quantity,
        reserved: item.reserved,
        available: item.quantity - item.reserved,
        updatedAt: item.updatedAt
      }))
    });
  } catch (error) {
    next(error);
  }
});

// Stock adjustment with inventory ledger entry
router.post("/inventory/:variantId/adjust", async (req: AuthRequest, res: Response, next) => {
  try {
    const params = z.string().uuid().safeParse(req.params.variantId);
    const body = z.object({
      quantity: z.number().int().min(0).max(100000),
      reason: z.string().min(3).max(300)
    }).safeParse(req.body);

    if (!params.success || !body.success) {
      return res.status(400).json({ error: "Invalid stock adjustment" });
    }

    const result = await prisma.$transaction(async (tx) => {
      const inventory = await tx.inventory.findUnique({
        where: { variantId: params.data },
        include: { variant: { include: { product: true } } }
      });

      if (!inventory) return { notFound: true as const };

      if (body.data.quantity < inventory.reserved) {
        return { conflict: true as const };
      }

      const updated = await tx.inventory.updateMany({
        where: {
          variantId: params.data,
          reserved: { lte: body.data.quantity }
        },
        data: { quantity: body.data.quantity }
      });

      if (updated.count !== 1) return { conflict: true as const };

      const delta = body.data.quantity - inventory.quantity;

      if (delta !== 0) {
        await tx.inventoryMovement.create({
          data: {
            variantId: params.data,
            type: "ADJUSTMENT",
            quantityDelta: delta,
            actorId: req.user!.id,
            reference: `WAREHOUSE_ADJUSTMENT:${body.data.reason}`
          }
        });
      }

      return {
        inventory: await tx.inventory.findUnique({
          where: { variantId: params.data }
        }),
        previousQuantity: inventory.quantity,
        delta
      };
    });

    if ("notFound" in result) {
      return res.status(404).json({ error: "Inventory record not found" });
    }

    if ("conflict" in result) {
      return res.status(409).json({
        error: "Quantity cannot be lower than currently reserved stock"
      });
    }

    return res.json({
      message: "Stock adjustment completed",
      ...result
    });
  } catch (error) {
    next(error);
  }
});

// Orders awaiting warehouse processing or already in fulfillment
router.get("/orders", async (_req, res: Response, next) => {
  try {
    const orders = await prisma.order.findMany({
      where: {
        status: { in: ["CONFIRMED", "PROCESSING", "SHIPPED"] }
      },
      include: {
        items: {
          include: {
            variant: {
              include: {
                product: {
                  select: { id: true, title: true, sellerId: true }
                }
              }
            }
          }
        },
        payment: {
          select: { status: true, providerReference: true }
        }
      },
      orderBy: { createdAt: "asc" },
      take: 100
    });

    return res.json({ orders });
  } catch (error) {
    next(error);
  }
});

// Controlled fulfillment transitions
router.patch("/orders/:orderId/status", async (req, res: Response, next) => {
  try {
    const params = z.string().uuid().safeParse(req.params.orderId);
    const body = z.object({
      status: z.enum(["PROCESSING", "SHIPPED", "DELIVERED"])
    }).safeParse(req.body);

    if (!params.success || !body.success) {
      return res.status(400).json({ error: "Invalid fulfillment request" });
    }

    const current = await prisma.order.findUnique({
      where: { id: params.data },
      select: { id: true, status: true }
    });

    if (!current) {
      return res.status(404).json({ error: "Order not found" });
    }

    const allowed: Record<string, string[]> = {
      CONFIRMED: ["PROCESSING"],
      PROCESSING: ["SHIPPED"],
      SHIPPED: ["DELIVERED"]
    };

    if (!allowed[current.status]?.includes(body.data.status)) {
      return res.status(409).json({
        error: `Invalid order transition: ${current.status} -> ${body.data.status}`
      });
    }

    const updated = await prisma.order.updateMany({
      where: {
        id: params.data,
        status: current.status as never
      },
      data: { status: body.data.status }
    });

    if (updated.count !== 1) {
      return res.status(409).json({
        error: "Order status changed concurrently. Refresh and retry."
      });
    }

    const order = await prisma.order.findUnique({
      where: { id: params.data },
      include: { items: true }
    });

    return res.json({
      message: "Order fulfillment status updated",
      order
    });
  } catch (error) {
    next(error);
  }
});

// Inventory movement audit trail
router.get("/movements", async (req, res: Response, next) => {
  try {
    const movements = await prisma.inventoryMovement.findMany({
      include: {
        variant: {
          select: {
            sku: true,
            name: true,
            product: { select: { title: true } }
          }
        }
      },
      orderBy: { createdAt: "desc" },
      take: 200
    });

    return res.json({ movements });
  } catch (error) {
    next(error);
  }
});

export default router;
