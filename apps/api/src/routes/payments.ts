import { Router, Response } from "express";
import { Prisma } from "@prisma/client";
import { timingSafeEqual } from "crypto";
import { z } from "zod";
import { prisma } from "../database";
import { authenticate, AuthRequest } from "../middleware/auth";

const router = Router();

const webhookSchema = z.object({
  eventId: z.string().min(8).max(150),
  orderId: z.string().uuid(),
  type: z.enum(["SUCCESS", "FAILED"]),
  providerReference: z.string().max(200).optional()
});

router.post(
  "/orders/:orderId/intent",
  authenticate,
  async (req: AuthRequest, res: Response) => {
    try {
      const order = await prisma.order.findFirst({
        where: {
          id: String(req.params.orderId),
          userId: req.user!.id
        },
        include: { reservations: true }
      });

      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }

      if (order.status !== "PENDING_PAYMENT") {
        return res.status(409).json({ error: "Order is not awaiting payment" });
      }

      const now = new Date();

      if (
        order.reservations.length === 0 ||
        order.reservations.some(
          (r) => r.status !== "ACTIVE" || r.expiresAt <= now
        )
      ) {
        return res.status(409).json({
          error: "Reservation expired or unavailable"
        });
      }

      const payment = await prisma.payment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          amount: order.total,
          status: "PENDING"
        },
        update: {}
      });

      return res.status(200).json({
        message: "Sandbox payment intent created",
        payment: {
          id: payment.id,
          orderId: payment.orderId,
          amount: payment.amount,
          status: payment.status,
          mode: "SANDBOX"
        }
      });
    } catch (error) {
      console.error("Payment intent error:", error);
      return res.status(500).json({
        error: "Could not create payment intent"
      });
    }
  }
);

router.post("/webhooks/sandbox", async (req, res) => {
  const configuredSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  const suppliedSecret = req.header("x-webhook-secret") ?? "";

  if (!configuredSecret) {
    return res.status(503).json({
      error: "Webhook secret is not configured"
    });
  }

  const expected = Buffer.from(configuredSecret);
  const supplied = Buffer.from(suppliedSecret);

  if (
    expected.length !== supplied.length ||
    !timingSafeEqual(expected, supplied)
  ) {
    return res.status(401).json({
      error: "Invalid webhook signature"
    });
  }

  const parsed = webhookSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid webhook payload",
      details: parsed.error.flatten()
    });
  }

  const event = parsed.data;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: event.orderId },
        include: { reservations: true, payment: true }
      });

      if (!order || !order.payment) {
        throw new Error("PAYMENT_NOT_FOUND");
      }

      const existingEvent = await tx.paymentEvent.findUnique({
        where: { eventId: event.eventId }
      });

      if (existingEvent) {
        if (
          existingEvent.paymentId !== order.payment.id ||
          existingEvent.eventType !== event.type
        ) {
          throw new Error("WEBHOOK_EVENT_ID_CONFLICT");
        }

        return {
          duplicate: true,
          paymentId: existingEvent.paymentId
        };
      }

      if (order.payment.status !== "PENDING") {
        throw new Error("PAYMENT_ALREADY_PROCESSED");
      }

      await tx.paymentEvent.create({
        data: {
          paymentId: order.payment.id,
          eventId: event.eventId,
          eventType: event.type,
          payload: event as unknown as Prisma.InputJsonValue
        }
      });

      if (event.type === "SUCCESS") {
        const now = new Date();

        const active = order.reservations.filter(
          (r) => r.status === "ACTIVE" && r.expiresAt > now
        );

        if (
          active.length !== order.reservations.length ||
          active.length === 0
        ) {
          throw new Error("RESERVATION_EXPIRED");
        }

        for (const reservation of active) {
          const changed = await tx.inventoryReservation.updateMany({
            where: {
              id: reservation.id,
              status: "ACTIVE",
              expiresAt: { gt: now }
            },
            data: { status: "CONFIRMED" }
          });

          if (changed.count !== 1) {
            throw new Error("RESERVATION_NO_LONGER_ACTIVE");
          }

          const inventory = await tx.inventory.updateMany({
            where: {
              variantId: reservation.variantId,
              quantity: { gte: reservation.quantity },
              reserved: { gte: reservation.quantity }
            },
            data: {
              quantity: { decrement: reservation.quantity },
              reserved: { decrement: reservation.quantity }
            }
          });

          if (inventory.count !== 1) {
            throw new Error("INVENTORY_CONFIRMATION_FAILED");
          }

          await tx.inventoryMovement.create({
            data: {
              variantId: reservation.variantId,
              type: "SALE",
              quantityDelta: -reservation.quantity,
              reservedDelta: -reservation.quantity,
              reference: `ORDER:${order.id}`,
              idempotencyKey: `SALE:${reservation.id}`
            }
          });
        }

        await tx.payment.update({
          where: { id: order.payment.id },
          data: {
            status: "SUCCESS",
            providerReference: event.providerReference
          }
        });

        await tx.order.update({
          where: { id: order.id },
          data: { status: "CONFIRMED" }
        });
      } else {
        for (const reservation of order.reservations) {
          if (reservation.status !== "ACTIVE") continue;

          const changed = await tx.inventoryReservation.updateMany({
            where: {
              id: reservation.id,
              status: "ACTIVE"
            },
            data: { status: "RELEASED" }
          });

          if (changed.count === 1) {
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
                reference: `ORDER:${order.id}`,
                idempotencyKey: `RELEASE:${reservation.id}`
              }
            });
          }
        }

        await tx.payment.update({
          where: { id: order.payment.id },
          data: {
            status: "FAILED",
            providerReference: event.providerReference
          }
        });

        await tx.order.update({
          where: { id: order.id },
          data: { status: "CANCELLED" }
        });
      }

      return {
        duplicate: false,
        paymentId: order.payment.id
      };
    });

    if (result.duplicate) {
      return res.status(200).json({
        message: "Duplicate event ignored",
        duplicate: true
      });
    }

    return res.status(200).json({
      message: `Payment ${event.type.toLowerCase()} processed`,
      duplicate: false,
      paymentId: result.paymentId
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const [existingEvent, targetOrder] = await Promise.all([
        prisma.paymentEvent.findUnique({
          where: { eventId: event.eventId }
        }),
        prisma.order.findUnique({
          where: { id: event.orderId },
          select: { payment: { select: { id: true } } }
        })
      ]);

      if (
        existingEvent &&
        existingEvent.paymentId === targetOrder?.payment?.id &&
        existingEvent.eventType === event.type
      ) {
        return res.status(200).json({
          message: "Duplicate event ignored",
          duplicate: true
        });
      }

      return res.status(409).json({
        error: "Webhook event ID conflict"
      });
    }

    if (error instanceof Error) {
      const conflicts = [
        "PAYMENT_NOT_FOUND",
        "PAYMENT_ALREADY_PROCESSED",
        "WEBHOOK_EVENT_ID_CONFLICT",
        "RESERVATION_EXPIRED",
        "RESERVATION_NO_LONGER_ACTIVE",
        "INVENTORY_CONFIRMATION_FAILED",
        "INVENTORY_RELEASE_FAILED"
      ];

      if (conflicts.includes(error.message)) {
        return res.status(409).json({
          error: error.message
        });
      }
    }

    console.error("Sandbox webhook error:", error);

    return res.status(500).json({
      error: "Webhook processing failed"
    });
  }
});

export default router;
