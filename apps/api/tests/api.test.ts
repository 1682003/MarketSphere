import request from "supertest";

const API = process.env.API_BASE_URL || "http://localhost:4002";
const client = request(API);

describe("MarketSphere API Integration Tests", () => {
  let customerToken = "";
  let customerEmail = "";
  let refreshToken = "";
  let rotatedRefreshToken = "";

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

  test("4. Categories endpoint returns categories", async () => {
    const response = await client.get("/api/categories");
    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.categories)).toBe(true);
  });

  test("5. Customer registration succeeds", async () => {
    customerEmail = `jest.customer.${Date.now()}@marketsphere.local`;

    const response = await client.post("/api/auth/register").send({
      name: "Jest Test Customer",
      email: customerEmail,
      password: "JestTest@12345",
      role: "CUSTOMER"
    });

    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe(customerEmail);
  });

  test("6. Customer login returns access and refresh tokens", async () => {
    const response = await client.post("/api/auth/login").send({
      email: customerEmail,
      password: "JestTest@12345"
    });

    expect(response.status).toBe(200);
    expect(response.body.accessToken).toBeDefined();
    expect(response.body.refreshToken).toBeDefined();
    expect(response.body.expiresIn).toBe(900);

    customerToken = response.body.accessToken;
    refreshToken = response.body.refreshToken;
  });

  test("7. Invalid login credentials are rejected", async () => {
    const response = await client.post("/api/auth/login").send({
      email: customerEmail,
      password: "WrongPassword@123"
    });

    expect(response.status).toBe(401);
    expect(response.body.accessToken).toBeUndefined();
  });

  test("8. Unauthenticated users cannot create products", async () => {
    const response = await client.post("/api/products").send({
      title: "Unauthorized Test Product"
    });

    expect(response.status).toBe(401);
  });

  test("9. Customers cannot create seller products", async () => {
    const response = await client
      .post("/api/products")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ title: "Customer Restricted Product" });

    expect(response.status).toBe(403);
  });

  test("10. Unauthenticated users cannot checkout", async () => {
    const response = await client.post("/api/orders/checkout").send({
      idempotencyKey: `unauthorized-${Date.now()}`,
      items: []
    });

    expect(response.status).toBe(401);
  });

  test("11. Unauthenticated users cannot access their orders", async () => {
    const response = await client.get("/api/orders/mine");
    expect(response.status).toBe(401);
  });

  test("12. Authenticated customer can access their cart", async () => {
    const response = await client
      .get("/api/cart")
      .set("Authorization", `Bearer ${customerToken}`);

    expect(response.status).toBe(200);
    expect(response.body.cart).toBeDefined();
  });

  test("13. Unauthenticated users cannot access cart", async () => {
    const response = await client.get("/api/cart");
    expect(response.status).toBe(401);
  });

  test("14. Unauthenticated users cannot access seller profile", async () => {
    const response = await client.get("/api/sellers/me");
    expect(response.status).toBe(401);
  });

  test("15. Customers cannot access warehouse inventory", async () => {
    const response = await client
      .get("/api/warehouse/inventory")
      .set("Authorization", `Bearer ${customerToken}`);

    expect(response.status).toBe(403);
  });

  test("16. Unauthenticated users cannot access warehouse inventory", async () => {
    const response = await client.get("/api/warehouse/inventory");
    expect(response.status).toBe(401);
  });

  test("17. Invalid webhook secret is rejected", async () => {
    const response = await client
      .post("/api/payments/webhooks/sandbox")
      .set("x-webhook-secret", "definitely-invalid-secret")
      .send({
        eventId: `jest-event-${Date.now()}`,
        orderId: "00000000-0000-4000-8000-000000000000",
        type: "FAILED"
      });

    expect([401, 503]).toContain(response.status);
  });

  test("18. Unauthenticated users cannot request refunds", async () => {
    const response = await client
      .post("/api/refunds/orders/00000000-0000-4000-8000-000000000000/refund")
      .send({ idempotencyKey: `refund-unauth-${Date.now()}` });

    expect(response.status).toBe(401);
  });

  test("19. Customers cannot request administrative refunds", async () => {
    const response = await client
      .post("/api/refunds/orders/00000000-0000-4000-8000-000000000000/refund")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ idempotencyKey: `refund-customer-${Date.now()}` });

    expect(response.status).toBe(403);
  });

  test("20. Refresh token rotation returns a new token", async () => {
    expect(refreshToken).toBeTruthy();

    const response = await client.post("/api/auth/refresh").send({
      refreshToken
    });

    expect(response.status).toBe(200);
    expect(response.body.accessToken).toBeDefined();
    expect(response.body.refreshToken).toBeDefined();
    expect(response.body.refreshToken).not.toBe(refreshToken);

    rotatedRefreshToken = response.body.refreshToken;
  });

  test("21. Reusing an old refresh token is rejected", async () => {
    const response = await client.post("/api/auth/refresh").send({
      refreshToken
    });

    expect(response.status).toBe(401);
  });

  test("22. Logout revokes the rotated refresh token", async () => {
    expect(rotatedRefreshToken).toBeTruthy();

    const logout = await client.post("/api/auth/logout").send({
      refreshToken: rotatedRefreshToken
    });

    expect(logout.status).toBe(200);

    const refresh = await client.post("/api/auth/refresh").send({
      refreshToken: rotatedRefreshToken
    });

    expect(refresh.status).toBe(401);
  });
});
