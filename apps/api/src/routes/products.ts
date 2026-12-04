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

export default router;
