import { Router, Response } from "express";
import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../database";
import { authenticate, authorize, AuthRequest } from "../middleware/auth";

const router = Router();

const refundSchema = z.object({
  idempotencyKey: z.string().min(8).max(100),
  reason: z.string().max(500).optional()
});

router.post(
  "/orders/:orderId/refund",
  authenticate,
  authorize(Role.ADMIN, Role.SUPPORT),
  async (req: AuthRequest, res: Response) => {
    const params = z.string().uuid().safeParse(req.params.orderId);
    const body = refundSchema.safeParse(req.body);

    if (!params.success || !body.success) {
      return res.status(400).json({
        error: "Invalid refund request"
      });
    }

    const orderId = params.data;
    const { idempotencyKey, reason } = body.data;

    try {
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: { payment: true }
      });

      if (!order || !order.payment) {
        return res.status(404).json({
          error: "Order or payment not found"
        });
      }

      const existing = await prisma.refund.findUnique({
        where: { idempotencyKey }
      });

      if (existing) {
        if (existing.paymentId !== order.payment.id) {
          return res.status(409).json({
            error: "Refund idempotency key already used"
          });
        }

        return res.status(200).json({
          message: "Existing refund returned",
          duplicate: true,
          refund: existing
        });
      }

      const refund = await prisma.$transaction(async (tx) => {
        const paymentChanged = await tx.payment.updateMany({
          where: {
            id: order.payment!.id,
            status: "SUCCESS"
          },
          data: { status: "REFUNDED" }
        });

        if (paymentChanged.count !== 1) {
          throw new Error("PAYMENT_NOT_REFUNDABLE");
        }

        const orderChanged = await tx.order.updateMany({
          where: {
            id: order.id,
            status: "CONFIRMED"
          },
          data: { status: "REFUNDED" }
        });

        if (orderChanged.count !== 1) {
          throw new Error("ORDER_NOT_REFUNDABLE");
        }

        return tx.refund.create({
          data: {
            paymentId: order.payment!.id,
            idempotencyKey,
            amount: order.payment!.amount,
            reason,
            status: "SUCCEEDED"
          }
        });
      });

      return res.status(201).json({
        message: "Sandbox refund processed",
        duplicate: false,
        mode: "SANDBOX",
        refund
      });
    } catch (error) {
      // Recover an existing refund after a concurrent retry.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const existing = await prisma.refund.findUnique({
          where: { idempotencyKey }
        });

        const targetPayment = await prisma.payment.findFirst({
          where: { orderId },
          select: { id: true }
        });

        if (existing && existing.paymentId === targetPayment?.id) {
          return res.status(200).json({
            message: "Existing refund returned",
            duplicate: true,
            refund: existing
          });
        }

        return res.status(409).json({
          error: "Refund idempotency conflict"
        });
      }

      if (
        error instanceof Error &&
        [
          "PAYMENT_NOT_REFUNDABLE",
          "ORDER_NOT_REFUNDABLE"
        ].includes(error.message)
      ) {
        const existing = await prisma.refund.findUnique({
          where: { idempotencyKey }
        });

        const targetPayment = await prisma.payment.findFirst({
          where: { orderId },
          select: { id: true }
        });

        if (existing && existing.paymentId === targetPayment?.id) {
          return res.status(200).json({
            message: "Existing refund returned",
            duplicate: true,
            refund: existing
          });
        }

        return res.status(409).json({
          error: error.message
        });
      }

      console.error("Refund processing error:", error);

      return res.status(500).json({
        error: "Refund processing failed"
      });
    }
  }
);

export default router;

