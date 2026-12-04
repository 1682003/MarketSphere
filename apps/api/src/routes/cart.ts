import { Router, Response } from "express";
import { z } from "zod";
import { prisma } from "../database";
import { authenticate, AuthRequest } from "../middleware/auth";
import { ProductStatus } from "@prisma/client";

const router = Router();

router.use(authenticate);

router.get("/", async (req: AuthRequest, res: Response) => {
  try {
    const cart = await prisma.cart.findUnique({
      where: { userId: req.user!.id },
      include: {
        items: {
          include: {
            variant: {
              include: {
                product: { include: { category: true } },
                inventory: true
              }
            }
          }
        }
      }
    });

    return res.json({ cart: cart ?? { items: [] } });
  } catch (error) {
    console.error("Cart fetch error:", error);
    return res.status(500).json({ error: "Could not fetch cart" });
  }
});

router.put("/items", async (req: AuthRequest, res: Response) => {
  try {
    const parsed = z.object({
      variantId: z.string().uuid(),
      quantity: z.number().int().min(1).max(100)
    }).safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid cart item" });
    }

    const { variantId, quantity } = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      const variant = await tx.productVariant.findFirst({
        where: {
          id: variantId,
          product: { status: ProductStatus.ACTIVE }
        },
        include: { inventory: true }
      });

      if (!variant || !variant.inventory) {
        return { unavailable: true as const };
      }

      const cart = await tx.cart.upsert({
        where: { userId: req.user!.id },
        create: { userId: req.user!.id },
        update: {}
      });

      const existing = await tx.cartItem.findUnique({
        where: {
          cartId_variantId: {
            cartId: cart.id,
            variantId
          }
        }
      });

      const available =
        variant.inventory.quantity - variant.inventory.reserved;

      if (quantity > available) {
        return { insufficient: true as const, available };
      }

      const item = await tx.cartItem.upsert({
        where: {
          cartId_variantId: {
            cartId: cart.id,
            variantId
          }
        },
        create: {
          cartId: cart.id,
          variantId,
          quantity
        },
        update: { quantity }
      });

      return { item, existing };
    });

    if ("unavailable" in result) {
      return res.status(404).json({ error: "Product unavailable" });
    }

    if ("insufficient" in result) {
      return res.status(409).json({
        error: "Insufficient stock",
        available: result.available
      });
    }

    return res.json({
      message: "Cart item saved",
      item: result.item
    });
  } catch (error) {
    console.error("Cart update error:", error);
    return res.status(500).json({ error: "Could not update cart" });
  }
});

router.delete("/items/:variantId", async (req: AuthRequest, res: Response) => {
  try {
    const parsed = z.string().uuid().safeParse(req.params.variantId);

    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid variant ID" });
    }

    const cart = await prisma.cart.findUnique({
      where: { userId: req.user!.id }
    });

    if (!cart) {
      return res.json({ message: "Cart is already empty" });
    }

    await prisma.cartItem.deleteMany({
      where: {
        cartId: cart.id,
        variantId: parsed.data
      }
    });

    return res.json({ message: "Cart item removed" });
  } catch (error) {
    console.error("Cart removal error:", error);
    return res.status(500).json({ error: "Could not remove cart item" });
  }
});

router.delete("/", async (req: AuthRequest, res: Response) => {
  try {
    const cart = await prisma.cart.findUnique({
      where: { userId: req.user!.id }
    });

    if (cart) {
      await prisma.cartItem.deleteMany({
        where: { cartId: cart.id }
      });
    }

    return res.json({ message: "Cart cleared" });
  } catch (error) {
    console.error("Cart clear error:", error);
    return res.status(500).json({ error: "Could not clear cart" });
  }
});

export default router;