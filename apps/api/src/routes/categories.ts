import { Router } from "express";
import { prisma } from "../database";

const router = Router();

router.get("/", async (req, res, next) => {
  try {
    const categories = await prisma.category.findMany({
      select: {
        id: true,
        name: true,
        slug: true,
        _count: { select: { products: true } }
      },
      orderBy: { name: "asc" }
    });

    return res.json({ categories });
  } catch (error) {
    next(error);
  }
});

export default router;
