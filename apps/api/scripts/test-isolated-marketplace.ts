import dotenv from "dotenv";
import path from "path";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

const prisma = new PrismaClient();
const API = "http://localhost:4002";

async function request(
  endpoint: string,
  method = "GET",
  body?: unknown,
  token?: string,
  secret?: string
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };

  if (token) headers.Authorization = `Bearer ${token}`;
  if (secret) headers["x-webhook-secret"] = secret;

  const response = await fetch(`${API}${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  return {
    status: response.status,
    ok: response.ok,
    data: await response.json().catch(() => ({}))
  };
}

async function registerCustomer(label: string) {
  const email = `isolated.${label}.${Date.now()}@marketsphere.local`;
  const password = "IsolatedTest@12345";

  const registration = await request("/api/auth/register", "POST", {
    name: `Isolated Test ${label}`,
    email,
    password,
    role: "CUSTOMER"
  });

  if (!registration.ok) {
    throw new Error(`Customer registration failed: ${JSON.stringify(registration.data)}`);
  }

  const login = await request("/api/auth/login", "POST", {
    email,
    password
  });

  if (!login.ok || !login.data.accessToken) {
    throw new Error(`Customer login failed: ${JSON.stringify(login.data)}`);
  }

  return login.data.accessToken as string;
}

async function main() {
  console.log("\n===== ISOLATED MARKETPLACE INTEGRATION TEST =====");

  if (!process.env.DATABASE_URL || !process.env.PAYMENT_WEBHOOK_SECRET) {
    throw new Error("DATABASE_URL or PAYMENT_WEBHOOK_SECRET missing.");
  }

  const category = await prisma.category.findFirst();

  if (!category) {
    throw new Error("No category found. Create a category before this test.");
  }

  const suffix = `${Date.now()}`;
  const passwordHash = await bcrypt.hash("IsolatedTest@12345", 10);

  // Create isolated seller.
  const seller = await prisma.user.create({
    data: {
      name: "Isolated Test Seller",
      email: `isolated.seller.${suffix}@marketsphere.local`,
      passwordHash,
      role: "SELLER"
    }
  });

  // Create an independent product with exactly one unit.
  const product = await prisma.product.create({
    data: {
      sellerId: seller.id,
      categoryId: category.id,
      title: `Isolated Concurrency Product ${suffix}`,
      slug: `isolated-concurrency-${suffix}`,
      status: "ACTIVE",
      variants: {
        create: {
          sku: `ISO-${suffix}`,
          name: "Test Variant",
          price: 499,
          inventory: {
            create: {
              quantity: 1,
              reserved: 0
            }
          }
        }
      },
    },
    include: {
      variants: {
        include: { inventory: true }
      }
    }
  });

  const variant = product.variants[0];

  console.log("Isolated SKU:", variant.sku);
  console.log("Initial quantity:", variant.inventory?.quantity);

  // Create two independent customers.
  const [tokenA, tokenB] = await Promise.all([
    registerCustomer("A"),
    registerCustomer("B")
  ]);

  console.log("\nSending simultaneous checkouts...");

  const timestamp = Date.now();

  const checkouts = await Promise.all([
    request("/api/orders/checkout", "POST", {
      idempotencyKey: `isolated-checkout-A-${timestamp}`,
      items: [{ variantId: variant.id, quantity: 1 }]
    }, tokenA),

    request("/api/orders/checkout", "POST", {
      idempotencyKey: `isolated-checkout-B-${timestamp}`,
      items: [{ variantId: variant.id, quantity: 1 }]
    }, tokenB)
  ]);

  console.log("Checkout statuses:", checkouts.map(x => x.status));

  const winners = checkouts.filter(x => x.ok);

  if (winners.length !== 1) {
    throw new Error(`Expected one checkout winner, received ${winners.length}.`);
  }

  const winnerIndex = checkouts.findIndex(x => x.ok);
  const winningToken = winnerIndex === 0 ? tokenA : tokenB;
  const orderId = winners[0].data.order?.id;

  if (!orderId) {
    throw new Error("Winning order ID missing.");
  }

  const reserved = await prisma.inventory.findUnique({
    where: { variantId: variant.id }
  });

  if (reserved?.quantity !== 1 || reserved.reserved !== 1) {
    throw new Error(`Unexpected reserved inventory: ${JSON.stringify(reserved)}`);
  }

  console.log("PASS: Exactly one checkout reserved the last unit.");

  // Create payment intent.
  const intent = await request(
    `/api/payments/orders/${orderId}/intent`,
    "POST",
    {},
    winningToken
  );

  if (!intent.ok) {
    throw new Error(`Payment intent failed: ${JSON.stringify(intent.data)}`);
  }

  console.log("PASS: Payment intent created.");

  // Replay the exact same event concurrently.
  const eventId = `isolated-event-${suffix}`;

  const webhookPayload = {
    eventId,
    orderId,
    type: "SUCCESS",
    providerReference: `isolated-provider-${suffix}`
  };

  console.log("\nSending two simultaneous identical payment webhooks...");

  const webhooks = await Promise.all([
    request(
      "/api/payments/webhooks/sandbox",
      "POST",
      webhookPayload,
      undefined,
      process.env.PAYMENT_WEBHOOK_SECRET
    ),
    request(
      "/api/payments/webhooks/sandbox",
      "POST",
      webhookPayload,
      undefined,
      process.env.PAYMENT_WEBHOOK_SECRET
    )
  ]);

  console.log("Webhook statuses:", webhooks.map(x => x.status));
  console.log("Webhook responses:", webhooks.map(x => x.data));

  if (webhooks.some(x => !x.ok)) {
    throw new Error("At least one webhook request failed.");
  }

  const finalOrder = await prisma.order.findUnique({
    where: { id: orderId },
    include: { payment: true, reservations: true }
  });

  const finalInventory = await prisma.inventory.findUnique({
    where: { variantId: variant.id }
  });

  const eventCount = await prisma.paymentEvent.count({
    where: { eventId }
  });

  if (
    finalOrder?.status !== "CONFIRMED" ||
    finalOrder.payment?.status !== "SUCCESS" ||
    finalOrder.reservations.some(r => r.status !== "CONFIRMED") ||
    finalInventory?.quantity !== 0 ||
    finalInventory.reserved !== 0 ||
    eventCount !== 1
  ) {
    throw new Error("Payment or inventory final-state verification failed.");
  }

  console.log("PASS: Duplicate concurrent webhook did not double-process payment.");
  console.log("PASS: Exactly one payment event recorded.");
  console.log("PASS: Inventory deducted exactly once.");

  // Verify an existing webhook event ID cannot be reused for another order.
  console.log("\nTesting webhook event ID reuse across different orders...");

  const tokenC = await registerCustomer("C");

  const secondProduct = await prisma.product.create({
    data: {
      sellerId: seller.id,
      categoryId: category.id,
      title: `Isolated Webhook Conflict Product ${suffix}`,
      slug: `isolated-webhook-conflict-${suffix}`,
      status: "ACTIVE",
      variants: {
        create: {
          sku: `ISO-CONFLICT-${suffix}`,
          name: "Conflict Test Variant",
          price: 299,
          inventory: {
            create: {
              quantity: 1,
              reserved: 0
            }
          }
        }
      }
    },
    include: {
      variants: {
        include: { inventory: true }
      }
    }
  });

  const secondVariant = secondProduct.variants[0];

  const secondCheckout = await request(
    "/api/orders/checkout",
    "POST",
    {
      idempotencyKey: `isolated-checkout-C-${suffix}`,
      items: [{ variantId: secondVariant.id, quantity: 1 }]
    },
    tokenC
  );

  if (!secondCheckout.ok || !secondCheckout.data.order?.id) {
    throw new Error(
      `Second isolated checkout failed: ${JSON.stringify(secondCheckout.data)}`
    );
  }

  const secondOrderId = secondCheckout.data.order.id as string;

  const secondIntent = await request(
    `/api/payments/orders/${secondOrderId}/intent`,
    "POST",
    {},
    tokenC
  );

  if (!secondIntent.ok) {
    throw new Error(
      `Second payment intent failed: ${JSON.stringify(secondIntent.data)}`
    );
  }

  const conflictingWebhook = await request(
    "/api/payments/webhooks/sandbox",
    "POST",
    {
      eventId,
      orderId: secondOrderId,
      type: "SUCCESS",
      providerReference: `conflicting-provider-${suffix}`
    },
    undefined,
    process.env.PAYMENT_WEBHOOK_SECRET
  );

  if (conflictingWebhook.status !== 409) {
    throw new Error(
      `Expected webhook event ID conflict (409), received ${conflictingWebhook.status}: ${JSON.stringify(conflictingWebhook.data)}`
    );
  }

  const secondOrderAfterConflict = await prisma.order.findUnique({
    where: { id: secondOrderId },
    include: { payment: true }
  });

  if (
    secondOrderAfterConflict?.status !== "PENDING_PAYMENT" ||
    secondOrderAfterConflict.payment?.status !== "PENDING"
  ) {
    throw new Error("Conflicting webhook modified the second order.");
  }

  console.log("PASS: Reusing an event ID for another order returns 409.");
  console.log("PASS: Conflicting webhook does not modify the second payment.");

  // Release the second order's test reservation.
  const cleanupWebhook = await request(
    "/api/payments/webhooks/sandbox",
    "POST",
    {
      eventId: `isolated-cleanup-${suffix}`,
      orderId: secondOrderId,
      type: "FAILED",
      providerReference: `cleanup-${suffix}`
    },
    undefined,
    process.env.PAYMENT_WEBHOOK_SECRET
  );

  if (!cleanupWebhook.ok) {
    throw new Error(
      `Second test order cleanup failed: ${JSON.stringify(cleanupWebhook.data)}`
    );
  }

  console.log("PASS: Second test order reservation released.");

  // Create an isolated ADMIN account for refund testing.
  const adminEmail = `isolated.admin.${suffix}@marketsphere.local`;

  await prisma.user.create({
    data: {
      name: "Isolated Refund Admin",
      email: adminEmail,
      passwordHash,
      role: "ADMIN"
    }
  });

  const adminLogin = await request("/api/auth/login", "POST", {
    email: adminEmail,
    password: "IsolatedTest@12345"
  });

  if (!adminLogin.ok || !adminLogin.data.accessToken) {
    throw new Error(`Admin login failed: ${JSON.stringify(adminLogin.data)}`);
  }

  const adminToken = adminLogin.data.accessToken as string;
  const refundKey = `isolated-refund-${suffix}`;

  console.log("\nTesting sandbox refund...");

  const concurrentRefunds = await Promise.all([
    request(
      `/api/refunds/orders/${orderId}/refund`,
      "POST",
      {
        idempotencyKey: refundKey,
        reason: "Automated concurrent refund test"
      },
      adminToken
    ),
    request(
      `/api/refunds/orders/${orderId}/refund`,
      "POST",
      {
        idempotencyKey: refundKey,
        reason: "Automated concurrent refund test"
      },
      adminToken
    )
  ]);

  console.log(
    "Concurrent refund statuses:",
    concurrentRefunds.map(x => x.status)
  );

  const refundStatuses = concurrentRefunds.map(x => x.status);

  if (
    !refundStatuses.includes(201) ||
    !refundStatuses.includes(200)
  ) {
    throw new Error(
      `Expected one 201 and one 200 concurrent refund response: ${JSON.stringify(concurrentRefunds)}`
    );
  }

  const refund2 = await request(
    `/api/refunds/orders/${orderId}/refund`,
    "POST",
    {
      idempotencyKey: refundKey,
      reason: "Automated concurrent refund test"
    },
    adminToken
  );

  if (
    refund2.status !== 200 ||
    refund2.data.duplicate !== true
  ) {
    throw new Error(
      `Subsequent duplicate refund failed: ${JSON.stringify(refund2.data)}`
    );
  }
  const refundCount = await prisma.refund.count({
    where: { paymentId: finalOrder.payment!.id }
  });

  const refundedOrder = await prisma.order.findUnique({
    where: { id: orderId },
    include: { payment: true }
  });

  if (
    refundCount !== 1 ||
    refundedOrder?.status !== "REFUNDED" ||
    refundedOrder.payment?.status !== "REFUNDED"
  ) {
    throw new Error("Refund database verification failed.");
  }

  console.log("PASS: Sandbox refund created.");
  console.log("PASS: Concurrent duplicate refunds returned one existing record.");
  console.log("PASS: Exactly one refund record exists.");

  console.log("\n===== FINAL RESULTS =====");
  console.log("PASS: Isolated last-item concurrent checkout");
  console.log("PASS: No inventory overselling");
  console.log("PASS: Concurrent duplicate payment webhook");
  console.log("PASS: Payment idempotency");
  console.log("PASS: Sandbox refund");
  console.log("PASS: Sequential refund idempotency");
  console.log("Order ID:", orderId);
  console.log("Test SKU:", variant.sku);
  console.log("Test data retained for inspection.");
}

main()
  .catch(error => {
    console.error("\nINTEGRATION TEST FAILED:");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });


