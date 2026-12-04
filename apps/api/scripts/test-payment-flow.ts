import dotenv from "dotenv";
import path from "path";

dotenv.config({
  path: path.resolve(process.cwd(), "../../.env")
});

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const API = "http://localhost:4002";

async function request(endpoint: string, method = "GET", body?: unknown, token?: string) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };

  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API}${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(`${method} ${endpoint} failed (${response.status}): ${JSON.stringify(data)}`);
  }

  return data;
}

async function main() {
  console.log("\n===== MARKTSPHERE PAYMENT FLOW TEST =====");

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is missing.");
  }

  if (!process.env.PAYMENT_WEBHOOK_SECRET) {
    throw new Error("PAYMENT_WEBHOOK_SECRET is missing from root .env.");
  }

  // 1. Find available product
  console.log("\n1. Checking inventory...");

  const variant = await prisma.productVariant.findFirst({
    where: {
      sku: "MS-HEADPHONES-001",
      product: { status: "ACTIVE" }
    },
    include: { inventory: true }
  });

  if (!variant || !variant.inventory) {
    throw new Error("Demo product or inventory not found.");
  }

  const available =
    variant.inventory.quantity - variant.inventory.reserved;

  console.log("Available stock:", available);

  if (available < 1) {
    throw new Error("No available stock. Test stopped without modifying inventory.");
  }

  // 2. Register fresh customer
  console.log("\n2. Registering test customer...");

  const email = `payment.test.${Date.now()}@marketsphere.local`;
  const password = "PaymentTest@12345";

  const registration: any = await request(
    "/api/auth/register",
    "POST",
    {
      name: "Payment Test Customer",
      email,
      password,
      role: "CUSTOMER"
    }
  );

  console.log("Customer registered:", registration.user.email);

  // 3. Login
  console.log("\n3. Logging in...");

  const login: any = await request(
    "/api/auth/login",
    "POST",
    { email, password }
  );

  const token = login.accessToken;

  if (!token) throw new Error("Login did not return an access token.");

  console.log("Login successful.");

  // 4. Checkout
  console.log("\n4. Creating checkout...");

  const idempotencyKey = `payment-test-${Date.now()}`;

  const checkout: any = await request(
    "/api/orders/checkout",
    "POST",
    {
      idempotencyKey,
      items: [{
        variantId: variant.id,
        quantity: 1
      }]
    },
    token
  );

  const orderId = checkout.order?.id;

  if (!orderId) throw new Error("Checkout did not return an order ID.");

  console.log("Checkout successful.");
  console.log("Order ID:", orderId);
  console.log("Order status:", checkout.order.status);

  // 5. Payment intent
  console.log("\n5. Creating sandbox payment intent...");

  const intent: any = await request(
    `/api/payments/orders/${orderId}/intent`,
    "POST",
    {},
    token
  );

  console.log("Payment intent:", intent.message);
  console.log("Payment status:", intent.payment?.status);

  // 6. Successful webhook
  console.log("\n6. Sending successful sandbox webhook...");

  const eventId = `payment-success-${Date.now()}`;

  const webhookPayload = {
    eventId,
    orderId,
    type: "SUCCESS",
    providerReference: `sandbox-${Date.now()}`
  };

  async function sendWebhook() {
    const response = await fetch(`${API}/api/payments/webhooks/sandbox`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": process.env.PAYMENT_WEBHOOK_SECRET!
      },
      body: JSON.stringify(webhookPayload)
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(`Webhook failed (${response.status}): ${JSON.stringify(data)}`);
    }

    return data;
  }

  const firstWebhook: any = await sendWebhook();

  console.log("First webhook response:", firstWebhook.message);
  console.log("Duplicate:", firstWebhook.duplicate);

  // 7. Replay identical webhook
  console.log("\n7. Replaying identical webhook...");

  const secondWebhook: any = await sendWebhook();

  console.log("Second webhook response:", secondWebhook.message);
  console.log("Duplicate:", secondWebhook.duplicate);

  if (secondWebhook.duplicate !== true) {
    throw new Error("Duplicate webhook was not correctly identified.");
  }

  // 8. Verify database
  console.log("\n8. Verifying final database state...");

  const finalOrder = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      payment: true,
      reservations: true
    }
  });

  const finalInventory = await prisma.inventory.findUnique({
    where: { variantId: variant.id }
  });

  if (!finalOrder || !finalInventory || !finalOrder.payment) {
    throw new Error("Final database records are incomplete.");
  }

  const result = {
    orderStatus: finalOrder.status,
    paymentStatus: finalOrder.payment.status,
    reservationStatuses: finalOrder.reservations.map(r => r.status),
    inventoryQuantity: finalInventory.quantity,
    inventoryReserved: finalInventory.reserved,
    paymentEventCount: await prisma.paymentEvent.count({
      where: { paymentId: finalOrder.payment.id }
    })
  };

  console.log(JSON.stringify(result, null, 2));

  if (
    result.orderStatus !== "CONFIRMED" ||
    result.paymentStatus !== "SUCCESS" ||
    result.reservationStatuses.some(s => s !== "CONFIRMED") ||
    result.inventoryQuantity !== 0 ||
    result.inventoryReserved !== 0 ||
    result.paymentEventCount !== 1
  ) {
    throw new Error("Final verification failed. Inspect the database state.");
  }

  console.log("\n======================================");
  console.log("PASS: PAYMENT FLOW VERIFIED");
  console.log("PASS: ORDER CONFIRMED");
  console.log("PASS: INVENTORY DEDUCTED");
  console.log("PASS: RESERVATION CONFIRMED");
  console.log("PASS: DUPLICATE WEBHOOK IGNORED");
  console.log("PASS: ONLY ONE PAYMENT EVENT RECORDED");
  console.log("======================================");
}

main()
  .catch(error => {
    console.error("\nPAYMENT TEST FAILED:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });