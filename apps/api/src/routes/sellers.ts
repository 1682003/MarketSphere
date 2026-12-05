import { Router, Response } from "express";
import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "../database";
import { authenticate, authorize, AuthRequest } from "../middleware/auth";

const router = Router();

router.post("/apply", authenticate, async (req: AuthRequest, res: Response, next) => {
  try {
    const body = z.object({
      storeName: z.string().min(2).max(120)
    }).safeParse(req.body);

    if (!body.success) return res.status(400).json({ error: "Invalid store name" });

    if (req.user!.role !== Role.CUSTOMER && req.user!.role !== Role.SELLER) {
      return res.status(403).json({
        error: "This account cannot submit a seller application"
      });
    }

    const existingProfile = await prisma.sellerProfile.findUnique({
      where: { userId: req.user!.id }
    });

    if (existingProfile && ["APPROVED", "SUSPENDED"].includes(existingProfile.status)) {
      return res.status(409).json({
        error: "An approved or suspended seller cannot submit a new application"
      });
    }

    const seller = await prisma.$transaction(async (tx) => {
      const profile = await tx.sellerProfile.upsert({
        where: { userId: req.user!.id },
        create: {
          userId: req.user!.id,
          storeName: body.data.storeName,
          status: "PENDING"
        },
        update: {
          storeName: body.data.storeName,
          status: "PENDING"
        }
      });

      await tx.user.update({
        where: { id: req.user!.id },
        data: { role: Role.SELLER }
      });

      return profile;
    });

    return res.status(201).json({
      message: "Seller application submitted for admin approval",
      seller
    });
  } catch (error) {
    next(error);
  }
});

router.get("/me", authenticate, authorize(Role.SELLER, Role.ADMIN), async (req: AuthRequest, res: Response, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: req.user!.id }
    });

    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const [productCount, activeProductCount, orderCount] = await Promise.all([
      prisma.product.count({ where: { sellerId: req.user!.id } }),
      prisma.product.count({
        where: { sellerId: req.user!.id, status: "ACTIVE" }
      }),
      prisma.order.count({
        where: {
          items: {
            some: {
              variant: {
                product: { sellerId: req.user!.id }
              }
            }
          }
        }
      })
    ]);

    return res.json({
      seller,
      metrics: { productCount, activeProductCount, orderCount }
    });
  } catch (error) {
    next(error);
  }
});

router.get("/me/products", authenticate, authorize(Role.SELLER, Role.ADMIN), async (req: AuthRequest, res: Response, next) => {
  try {
    const products = await prisma.product.findMany({
      where: req.user!.role === Role.ADMIN ? {} : { sellerId: req.user!.id },
      include: {
        category: true,
        variants: { include: { inventory: true } }
      },
      orderBy: { createdAt: "desc" },
      take: 100
    });

    return res.json({ products });
  } catch (error) {
    next(error);
  }
});

router.get("/me/orders", authenticate, authorize(Role.SELLER, Role.ADMIN), async (req: AuthRequest, res: Response, next) => {
  try {
    const sellerFilter = req.user!.role === Role.ADMIN ? {} : {
      items: {
        some: {
          variant: {
            product: { sellerId: req.user!.id }
          }
        }
      }
    };

    const orders = await prisma.order.findMany({
      where: sellerFilter,
      select: {
        id: true,
        status: true,
        createdAt: true,
        user: { select: { id: true, name: true } },
        items: {
          where: req.user!.role === Role.ADMIN ? {} : {
            variant: { product: { sellerId: req.user!.id } }
          },
          include: {
            variant: {
              include: {
                product: {
                  select: { id: true, title: true, sellerId: true }
                }
              }
            }
          }
        }
      },
      orderBy: { createdAt: "desc" },
      take: 100
    });

    return res.json({ orders });
  } catch (error) {
    next(error);
  }
});

router.get("/admin/pending", authenticate, authorize(Role.ADMIN), async (_req, res: Response, next) => {
  try {
    const sellers = await prisma.sellerProfile.findMany({
      where: { status: "PENDING" },
      include: {
        user: {
          select: { id: true, name: true, email: true, createdAt: true }
        }
      },
      orderBy: { createdAt: "asc" }
    });

    return res.json({ sellers });
  } catch (error) {
    next(error);
  }
});

router.patch("/admin/:sellerId/status", authenticate, authorize(Role.ADMIN), async (req, res: Response, next) => {
  try {
    const params = z.string().uuid().safeParse(req.params.sellerId);
    const body = z.object({
      status: z.enum(["APPROVED", "REJECTED", "SUSPENDED"])
    }).safeParse(req.body);

    if (!params.success || !body.success) {
      return res.status(400).json({ error: "Invalid seller review request" });
    }

    const seller = await prisma.sellerProfile.update({
      where: { id: params.data },
      data: { status: body.data.status }
    });

    return res.json({
      message: `Seller ${body.data.status.toLowerCase()}`,
      seller
    });
  } catch (error) {
    next(error);
  }
});

export default router;
