import dotenv from "dotenv";
import path from "path";

dotenv.config({
  path: path.resolve(process.cwd(), "../../.env")
});

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const API = "http://localhost:4002";

async function apiRequest(
  endpoint: string,
  method = "GET",
  body?: unknown,
  token?: string,
  extraHeaders: Record<string, string> = {}
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...extraHeaders
  };

  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API}${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const data = await response.json().catch(() => ({}));

  return {
    status: response.status,
    ok: response.ok,
    data
  };
}

async function createCustomer(label: string) {
  const email = `concurrency.${label}.${Date.now()}.${Math.random()
    .toString(36).slice(2, 7)}@marketsphere.local`;

  const password = "ConcurrencyTest@12345";

  const registration = await apiRequest("/api/auth/register", "POST", {
    name: `Concurrency Customer ${label}`,
    email,
    password,
    role: "CUSTOMER"
  });

  if (!registration.ok) {
    throw new Error(`Registration failed: ${JSON.stringify(registration.data)}`);
  }

  const login = await apiRequest("/api/auth/login", "POST", {
    email,
    password
  });

  if (!login.ok || !login.data.accessToken) {
    throw new Error(`Login failed: ${JSON.stringify(login.data)}`);
  }

  return {
    email,
    token: login.data.accessToken as string
  };
}

async function main() {
  console.log("\n===== MARKETPLACE CONCURRENCY TEST =====");

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL missing.");
  }

  if (!process.env.PAYMENT_WEBHOOK_SECRET) {
    throw new Error("PAYMENT_WEBHOOK_SECRET missing.");
  }

  // 1. Find the demo product.
  console.log("\n1. Inspecting demo inventory...");

  const variant = await prisma.productVariant.findUnique({
    where: { sku: "MS-HEADPHONES-001" },
    include: {
      product: true,
      inventory: true
    }
  });

  if (!variant || !variant.inventory) {
    throw new Error("Demo variant or inventory not found.");
  }

  if (variant.product.status !== "ACTIVE") {
    throw new Error("Demo product is not ACTIVE.");
  }

  const activeReservations = await prisma.inventoryReservation.count({
    where: {
      variantId: variant.id,
      status: "ACTIVE"
    }
  });

  if (activeReservations !== 0 || variant.inventory.reserved !== 0) {
    throw new Error(
      "Active reservations exist. Refusing to overwrite inventory."
    );
  }

  console.log(`SKU: ${variant.sku}`);
  console.log(`Current quantity: ${variant.inventory.quantity}`);
  console.log("Active reservations: 0");

  // 2. Prepare exactly one unit for this isolated test.
  console.log("\n2. Preparing exactly ONE unit for concurrency test...");

  await prisma.inventory.update({
    where: { variantId: variant.id },
    data: {
      quantity: 1,
      reserved: 0
    }
  });

  console.log("Test inventory prepared.");

  // 3. Create two independent customers.
  console.log("\n3. Registering two customers...");

  const [customerA, customerB] = await Promise.all([
    createCustomer("A"),
    createCustomer("B")
  ]);

  console.log("Customer A registered and authenticated.");
  console.log("Customer B registered and authenticated.");

  // 4. Submit both checkout requests at the same time.
  console.log("\n4. Sending TWO simultaneous checkout requests...");

  const timestamp = Date.now();

  const checkoutResults = await Promise.all([
    apiRequest(
      "/api/orders/checkout",
      "POST",
      {
        idempotencyKey: `concurrency-A-${timestamp}`,
        items: [{ variantId: variant.id, quantity: 1 }]
      },
      customerA.token
    ),
    apiRequest(
      "/api/orders/checkout",
      "POST",
      {
        idempotencyKey: `concurrency-B-${timestamp}`,
        items: [{ variantId: variant.id, quantity: 1 }]
      },
      customerB.token
    )
  ]);

  const winners = checkoutResults.filter(result => result.ok);
  const losers = checkoutResults.filter(result => !result.ok);

  console.log("Customer A HTTP status:", checkoutResults[0].status);
  console.log("Customer B HTTP status:", checkoutResults[1].status);

  if (winners.length !== 1 || losers.length !== 1) {
    throw new Error(
      `Expected exactly one successful checkout. Successes: ${winners.length}`
    );
  }

  const winner = winners[0];
  const orderId =
    winner.data.order?.id ??
    winner.data.orderId ??
    winner.data.id;

  if (!orderId) {
    throw new Error(
      `Could not extract winning order ID: ${JSON.stringify(winner.data)}`
    );
  }

  console.log("\nPASS: Exactly one customer won the last item.");
  console.log("Winning order:", orderId);
  console.log("Losing customer was rejected:", losers[0].status);

  // 5. Verify inventory reservation.
  console.log("\n5. Verifying inventory reservation...");

  const reservedInventory = await prisma.inventory.findUnique({
    where: { variantId: variant.id }
  });

  if (
    !reservedInventory ||
    reservedInventory.quantity !== 1 ||
    reservedInventory.reserved !== 1
  ) {
    throw new Error(
      `Unexpected inventory after checkout: ${JSON.stringify(reservedInventory)}`
    );
  }

  console.log("PASS: One unit reserved, none oversold.");

  // 6. Create payment intent for the winning order.
  console.log("\n6. Creating winning customer's payment intent...");

  const intent = await apiRequest(
    `/api/payments/orders/${orderId}/intent`,
    "POST",
    {},
    winner === checkoutResults[0] ? customerA.token : customerB.token
  );

  if (!intent.ok) {
    throw new Error(`Payment intent failed: ${JSON.stringify(intent.data)}`);
  }

  console.log("Payment intent created.");

  // 7. Complete sandbox payment.
  console.log("\n7. Completing sandbox payment...");

  const webhook = await apiRequest(
    "/api/payments/webhooks/sandbox",
    "POST",
    {
      eventId: `concurrency-success-${timestamp}`,
      orderId,
      type: "SUCCESS",
      providerReference: `sandbox-concurrency-${timestamp}`
    },
    undefined,
    {
      "x-webhook-secret": process.env.PAYMENT_WEBHOOK_SECRET
    }
  );

  if (!webhook.ok) {
    throw new Error(`Webhook failed: ${JSON.stringify(webhook.data)}`);
  }

  console.log("Sandbox payment completed.");

  // 8. Verify final database state.
  console.log("\n8. Verifying final database state...");

  const [finalOrder, finalInventory, eventCount] = await Promise.all([
    prisma.order.findUnique({
      where: { id: orderId },
      include: {
        payment: true,
        reservations: true
      }
    }),
    prisma.inventory.findUnique({
      where: { variantId: variant.id }
    }),
    prisma.paymentEvent.count({
      where: {
        eventId: `concurrency-success-${timestamp}`
      }
    })
  ]);

  const finalState = {
    orderStatus: finalOrder?.status,
    paymentStatus: finalOrder?.payment?.status,
    reservations: finalOrder?.reservations.map(r => r.status),
    inventoryQuantity: finalInventory?.quantity,
    inventoryReserved: finalInventory?.reserved,
    paymentEventCount: eventCount
  };

  console.log(JSON.stringify(finalState, null, 2));

  if (
    finalOrder?.status !== "CONFIRMED" ||
    finalOrder.payment?.status !== "SUCCESS" ||
    !finalOrder.reservations.every(r => r.status === "CONFIRMED") ||
    finalInventory?.quantity !== 0 ||
    finalInventory.reserved !== 0 ||
    eventCount !== 1
  ) {
    throw new Error("Final concurrency/payment verification failed.");
  }

  console.log("\n======================================");
  console.log("PASS: CONCURRENT CHECKOUT TEST");
  console.log("PASS: ONLY ONE CUSTOMER PURCHASED LAST ITEM");
  console.log("PASS: NO INVENTORY OVERSELLING");
  console.log("PASS: WINNING PAYMENT COMPLETED");
  console.log("PASS: INVENTORY RESERVED AND DEDUCTED CORRECTLY");
  console.log("======================================");
}

main()
  .catch(error => {
    console.error("\nCONCURRENCY TEST FAILED:");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });