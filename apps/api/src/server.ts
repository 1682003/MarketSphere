import path from "path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import { ZodError } from "zod";
import { prisma } from "./database";
import authRoutes from "./routes/auth";
import cartRoutes from "./routes/cart";
import productRoutes from "./routes/products";
import orderRoutes from "./routes/orders";
import paymentRoutes from "./routes/payments";
import refundRoutes from "./routes/refunds";
import sellerRoutes from "./routes/sellers";
import categoryRoutes from "./routes/categories";
import warehouseRoutes from "./routes/warehouse";
import { expireReservations } from "./workers/reservationWorker";

const app = express();

app.use(helmet());
app.use(cors({
  origin: process.env.WEB_ORIGIN?.split(",") ?? ["http://localhost:3000"],
  credentials: true
}));
app.use(express.json({ limit: "1mb" }));
app.use(pinoHttp({
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode })
  }
}));

app.use("/api", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false
}));

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "marketsphere-api" });
});

app.get("/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ready", database: "connected" });
  } catch {
    res.status(503).json({ status: "not_ready", database: "disconnected" });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/refunds", refundRoutes);
app.use("/api/sellers", sellerRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/warehouse", warehouseRoutes);

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    error.type === "entity.parse.failed"
  ) {
    return res.status(400).json({ error: "Invalid JSON request body" });
  }

  if (error instanceof ZodError) {
    return res.status(400).json({
      error: "Validation failed",
      details: error.issues
    });
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  ) {
    return res.status(409).json({ error: "A record with this value already exists" });
  }

  console.error(error);
  return res.status(500).json({ error: "Internal server error" });
});

const reservationExpiryTimer = setInterval(() => {
  void expireReservations().catch((error: unknown) => console.error("Reservation worker failed:", error));
}, 30000);
void expireReservations().catch((error: unknown) => console.error("Initial reservation cleanup failed:", error));

const port = Number(process.env.API_PORT ?? 4002);

const server = app.listen(port, () => {
  console.log(`MarketSphere API running on port ${port}`);
});

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

export default app;
