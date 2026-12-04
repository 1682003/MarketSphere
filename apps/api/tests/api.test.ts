import request from "supertest";

const API = process.env.API_BASE_URL || "http://localhost:4002";

const client = request(API);

describe("MarketSphere API Integration Tests", () => {
  let customerToken = "";
  let customerEmail = "";

  beforeAll(async () => {
    const health = await client.get("/health");
    expect(health.status).toBe(200);
  });

  test("1. Health endpoint responds successfully", async () => {
    const response = await client.get("/health");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });

  test("2. Readiness endpoint confirms database connection", async () => {
    const response = await client.get("/ready");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ready");
    expect(response.body.database).toBe("connected");
  });

  test("3. Product catalog returns product collection", async () => {
    const response = await client.get("/api/products");

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.products)).toBe(true);
  });

  test("4. Customer registration succeeds", async () => {
    customerEmail =
      `jest.customer.${Date.now()}@marketsphere.local`;

    const response = await client
      .post("/api/auth/register")
      .send({
        name: "Jest Test Customer",
        email: customerEmail,
        password: "JestTest@12345",
        role: "CUSTOMER"
      });

    expect(response.status).toBe(201);
    expect(response.body.user).toBeDefined();
    expect(response.body.user.email).toBe(customerEmail);
  });

  test("5. Customer login returns access token", async () => {
    const response = await client
      .post("/api/auth/login")
      .send({
        email: customerEmail,
        password: "JestTest@12345"
      });

    expect(response.status).toBe(200);
    expect(response.body.accessToken).toBeDefined();

    customerToken = response.body.accessToken;
  });

  test("6. Invalid login credentials are rejected", async () => {
    const response = await client
      .post("/api/auth/login")
      .send({
        email: customerEmail,
        password: "WrongPassword@123"
      });

    expect(response.status).toBe(401);
    expect(response.body.accessToken).toBeUndefined();
  });

  test("7. Unauthenticated users cannot create products", async () => {
    const response = await client
      .post("/api/products")
      .send({
        title: "Unauthorized Test Product"
      });

    expect(response.status).toBe(401);
  });

  test("8. Customers cannot create seller products", async () => {
    expect(customerToken).toBeTruthy();

    const response = await client
      .post("/api/products")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        title: "Customer Restricted Product"
      });

    expect(response.status).toBe(403);
  });

  test("9. Unauthenticated users cannot checkout", async () => {
    const response = await client
      .post("/api/orders/checkout")
      .send({
        idempotencyKey: `unauthorized-${Date.now()}`,
        items: []
      });

    expect(response.status).toBe(401);
  });

  test("10. Unauthenticated users cannot access their orders", async () => {
    const response = await client.get("/api/orders/mine");

    expect(response.status).toBe(401);
  });
  test("11. Unauthenticated users cannot request refunds", async () => {
    const response = await client
      .post("/api/refunds/orders/00000000-0000-4000-8000-000000000000/refund")
      .send({
        idempotencyKey: `refund-unauth-${Date.now()}`
      });

    expect(response.status).toBe(401);
  });

  test("12. Customers cannot request administrative refunds", async () => {
    const response = await client
      .post("/api/refunds/orders/00000000-0000-4000-8000-000000000000/refund")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        idempotencyKey: `refund-customer-${Date.now()}`
      });

    expect(response.status).toBe(403);
  });
});
