import { Router } from "express";
import { z } from "zod";
import { prisma } from "../database";
import { authenticate, authorize, AuthRequest } from "../middleware/auth";
import { Role, ProductStatus } from "@prisma/client";

const router = Router();

router.get("/", async (_req, res, next) => {
  try {
    const products = await prisma.product.findMany({
      where: { status: ProductStatus.ACTIVE },
      include: {
        category: true,
        variants: {
          include: { inventory: true }
        }
      },
      orderBy: { createdAt: "desc" },
      take: 100
    });

    res.json({ products });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/",
  authenticate,
  authorize(Role.SELLER, Role.ADMIN),
  async (req: AuthRequest, res, next) => {
    try {
      const input = z.object({
        title: z.string().min(3).max(150),
        slug: z.string().min(3).max(170).regex(/^[a-z0-9-]+$/),
        description: z.string().max(5000).optional(),
        categoryId: z.string().uuid(),
        sku: z.string().min(2).max(80),
        variantName: z.string().min(1).max(100),
        price: z.number().positive(),
        initialStock: z.number().int().min(0).max(100000)
      }).parse(req.body);

      if (req.user!.role === Role.SELLER) {
        const sellerProfile = await prisma.sellerProfile.findUnique({
          where: { userId: req.user!.id },
          select: { status: true }
        });

        if (!sellerProfile || sellerProfile.status !== "APPROVED") {
          return res.status(403).json({
            error: "Seller account must be approved before publishing products"
          });
        }
      }

      const product = await prisma.product.create({
        data: {
          sellerId: req.user!.id,
          categoryId: input.categoryId,
          title: input.title,
          slug: input.slug,
          description: input.description,
          status: ProductStatus.DRAFT,
          variants: {
            create: {
              sku: input.sku,
              name: input.variantName,
              price: input.price,
              inventory: {
                create: { quantity: input.initialStock }
              }
            }
          }
        },
        include: {
          variants: { include: { inventory: true } },
          category: true
        }
      });

      res.status(201).json({ product });
    } catch (error) {
      next(error);
    }
  }
);


router.patch(
  "/:productId/variants/:variantId/inventory",
  authenticate,
  authorize(Role.SELLER, Role.ADMIN),
  async (req: AuthRequest, res, next) => {
    try {
      const params = z.object({
        productId: z.string().uuid(),
        variantId: z.string().uuid()
      }).safeParse(req.params);

      const body = z.object({
        quantity: z.number().int().min(0).max(100000)
      }).safeParse(req.body);

      if (!params.success || !body.success) {
        return res.status(400).json({
          error: "Invalid inventory update request"
        });
      }

      const { productId, variantId } = params.data;
      const { quantity } = body.data;

      const result = await prisma.$transaction(async (tx) => {
        const variant = await tx.productVariant.findFirst({
          where: {
            id: variantId,
            productId,
            ...(req.user!.role === Role.ADMIN
              ? {}
              : { product: { is: { sellerId: req.user!.id } } })
          },
          include: { inventory: true }
        });

        if (!variant || !variant.inventory) {
          return { notFound: true as const };
        }

        const updated = await tx.inventory.updateMany({
          where: {
            variantId,
            reserved: { lte: quantity }
          },
          data: { quantity }
        });

        if (updated.count !== 1) {
          return { conflict: true as const };
        }

        const inventory = await tx.inventory.findUnique({
          where: { variantId }
        });

        const quantityDelta = quantity - variant.inventory.quantity;

        if (quantityDelta !== 0) {
          await tx.inventoryMovement.create({
            data: {
              variantId,
              type: "ADJUSTMENT",
              quantityDelta,
              actorId: req.user!.id,
              reference: "MANUAL_STOCK_ADJUSTMENT"
            }
          });
        }

        return { inventory };
      });

      if ("notFound" in result) {
        return res.status(404).json({
          error: "Product variant not found"
        });
      }

      if ("conflict" in result) {
        return res.status(409).json({
          error: "New stock cannot be lower than reserved stock"
        });
      }

      return res.json({
        message: "Inventory updated successfully",
        inventory: result.inventory
      });
    } catch (error) {
      next(error);
    }
  }
);


router.patch(
  "/:productId/status",
  authenticate,
  authorize(Role.SELLER, Role.ADMIN),
  async (req: AuthRequest, res, next) => {
    try {
      const params = z.object({
        productId: z.string().uuid()
      }).safeParse(req.params);

      const body = z.object({
        status: z.enum(["ACTIVE", "INACTIVE", "DRAFT"])
      }).safeParse(req.body);

      if (!params.success || !body.success) {
        return res.status(400).json({
          error: "Invalid product status request"
        });
      }

      const product = await prisma.product.findFirst({
        where: {
          id: params.data.productId,
          ...(req.user!.role === Role.ADMIN
            ? {}
            : { sellerId: req.user!.id })
        }
      });

      if (!product) {
        return res.status(404).json({
          error: "Product not found"
        });
      }

      if (req.user!.role === Role.SELLER && body.data.status === "ACTIVE") {
        const sellerProfile = await prisma.sellerProfile.findUnique({
          where: { userId: req.user!.id },
          select: { status: true }
        });

        if (!sellerProfile || sellerProfile.status !== "APPROVED") {
          return res.status(403).json({
            error: "Seller account must be approved before activating products"
          });
        }
      }

      const updated = await prisma.product.update({
        where: { id: product.id },
        data: { status: body.data.status }
      });

      return res.json({
        message: "Product status updated",
        product: updated
      });
    } catch (error) {
      next(error);
    }
  }
);
export default router;
