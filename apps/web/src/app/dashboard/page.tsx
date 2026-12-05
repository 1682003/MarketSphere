"use client";
import { logoutSession, authenticatedFetch } from "@/lib/auth";

import { useCallback, useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4002";

type User = {
  id: string;
  name: string;
  email: string;
  role: string;
};

type Row = Record<string, any>;

export default function DashboardPage() {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [profile, setProfile] = useState<Row | null>(null);
  const [products, setProducts] = useState<Row[]>([]);
  const [orders, setOrders] = useState<Row[]>([]);
  const [applications, setApplications] = useState<Row[]>([]);
  const [inventory, setInventory] = useState<Row[]>([]);
  const [movements, setMovements] = useState<Row[]>([]);

  const [storeName, setStoreName] = useState("");
  const [productForm, setProductForm] = useState({
    title: "",
    slug: "",
    description: "",
    categoryId: "",
    sku: "",
    variantName: "Standard",
    price: "499",
    initialStock: "10",
  });

  const [adjustments, setAdjustments] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [refundOrderId, setRefundOrderId] = useState("");
  const [refundReason, setRefundReason] = useState("");

  const request = useCallback(async (
    path: string,
    method = "GET",
    body?: unknown
  ) => {
    const response = await authenticatedFetch(`${API}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${localStorage.getItem("marketsphere_token") || ""}`,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || data.message || `Request failed: ${response.status}`);
    }

    return data;
  }, []);

  const loadDashboard = useCallback(async (role: string) => {
    setError("");

    try {
      if (role === "CUSTOMER") {
        const result = await request("/api/orders/mine");
        setOrders(result.orders || []);
      }

      if (role === "SELLER") {
        const [p, productsResult, ordersResult] = await Promise.all([
          request("/api/sellers/me"),
          request("/api/sellers/me/products"),
          request("/api/sellers/me/orders"),
        ]);
        setProfile(p);
        setProducts(productsResult.products || []);
        setOrders(ordersResult.orders || []);
      }

      if (role === "ADMIN") {
        const result = await request("/api/sellers/admin/pending");
        setApplications(result.sellers || []);
      }

      if (role === "WAREHOUSE" || role === "ADMIN") {
        const [stock, movementResult, orderResult] = await Promise.all([
          request("/api/warehouse/inventory"),
          request("/api/warehouse/movements"),
          request("/api/warehouse/orders"),
        ]);
        setInventory(stock.inventory || []);
        setMovements(movementResult.movements || []);
        if (role === "WAREHOUSE") setOrders(orderResult.orders || []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load dashboard data.");
    }
  }, [request]);

  useEffect(() => {
    const savedToken = localStorage.getItem("marketsphere_token");
    const savedUser = localStorage.getItem("marketsphere_user");

    if (!savedToken || !savedUser) {
      window.location.href = "/account";
      return;
    }

    try {
      const parsed = JSON.parse(savedUser) as User;
      setToken(savedToken);
      setUser(parsed);
      void loadDashboard(parsed.role).finally(() => setLoading(false));
    } catch {
      localStorage.removeItem("marketsphere_token");
      localStorage.removeItem("marketsphere_user");
      window.location.href = "/account";
    }
  }, [loadDashboard]);

  async function perform(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage("");
    setError("");

    try {
      await action();
      setMessage(success);
      if (user) await loadDashboard(user.role);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  function logout() {
    void logoutSession();
  }

  async function applyAsSeller(e: React.FormEvent) {
    e.preventDefault();
    await perform(
      () => request("/api/sellers/apply", "POST", { storeName }),
      "Seller application submitted. Sign out and sign in again to refresh your role."
    );
    setStoreName("");
  }

  async function createProduct(e: React.FormEvent) {
    e.preventDefault();

    const body = {
      title: productForm.title,
      slug: productForm.slug || productForm.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
      description: productForm.description,
      categoryId: productForm.categoryId,
      sku: productForm.sku,
      variantName: productForm.variantName,
      price: Number(productForm.price),
      initialStock: Number(productForm.initialStock),
    };

    await perform(
      () => request("/api/products", "POST", body),
      "Product submitted. Check its status in your product list."
    );

    setProductForm({
      title: "",
      slug: "",
      description: "",
      categoryId: "",
      sku: "",
      variantName: "Standard",
      price: "499",
      initialStock: "10",
    });
  }

  async function reviewSeller(sellerId: string, status: string) {
    await perform(
      () => request(`/api/sellers/admin/${sellerId}/status`, "PATCH", { status }),
      `Seller application ${status.toLowerCase()}.`
    );
  }

  async function adjustStock(variantId: string) {
    const quantity = Number(adjustments[variantId]);
    const reason = reasons[variantId] || "";

    if (!Number.isInteger(quantity) || quantity < 0 || reason.trim().length < 3) {
      setError("Enter a valid stock quantity and a reason of at least 3 characters.");
      return;
    }

    await perform(
      () => request(`/api/warehouse/inventory/${variantId}/adjust`, "POST", {
        quantity,
        reason,
      }),
      "Inventory quantity updated and movement recorded."
    );
  }

  async function updateFulfillment(orderId: string, status: string) {
    await perform(
      () => request(`/api/warehouse/orders/${orderId}/status`, "PATCH", { status }),
      `Order moved to ${status}.`
    );
  }

  async function processRefund(e: React.FormEvent) {
    e.preventDefault();

    if (!refundOrderId.trim()) {
      setError("Enter the order ID.");
      return;
    }

    await perform(
      () => request(`/api/refunds/orders/${refundOrderId.trim()}/refund`, "POST", {
        idempotencyKey: crypto.randomUUID(),
        reason: refundReason,
      }),
      "Sandbox refund processed."
    );

    setRefundOrderId("");
    setRefundReason("");
  }

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 text-slate-700">
        Loading MarketSphere dashboard...
      </main>
    );
  }

  const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
  const buttonClass = "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";
  const cardClass = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b bg-white px-6 py-5">
        <div>
          <a href="/store" className="text-2xl font-black text-indigo-700">MarketSphere</a>
          <p className="text-sm text-slate-500">{user.role} Dashboard</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="font-semibold">{user.name}</p>
            <p className="text-xs text-slate-500">{user.email}</p>
          </div>
          <button onClick={logout} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white">
            Logout
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-8 px-5 py-8">
        <div>
          <h1 className="text-3xl font-black">Welcome, {user.name}</h1>
          <p className="mt-1 text-slate-600">Manage your {user.role.toLowerCase()} operations.</p>
          <nav className="mt-4 flex flex-wrap gap-3 text-sm font-semibold">
            <a className="rounded-lg bg-white px-4 py-2 shadow-sm" href="/store">Marketplace</a>
            <a className="rounded-lg bg-white px-4 py-2 shadow-sm" href="/cart">Shopping cart</a>
            <a className="rounded-lg bg-white px-4 py-2 shadow-sm" href="/account">Account</a>
          </nav>
        </div>

        {message && <div className="break-words rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800">{message}</div>}
        {error && <div className="break-words rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}

        {user.role === "CUSTOMER" && (
          <>
            <section className={cardClass}>
              <h2 className="text-xl font-bold">Become a seller</h2>
              <p className="mt-1 text-sm text-slate-500">Submit your store for marketplace administrator approval.</p>
              <form onSubmit={applyAsSeller} className="mt-4 flex flex-col gap-3 sm:flex-row">
                <input className={inputClass} required minLength={2} maxLength={120} value={storeName} onChange={e => setStoreName(e.target.value)} placeholder="Your store name" />
                <button disabled={busy} className={buttonClass}>Submit application</button>
              </form>
            </section>

            <section className={cardClass}>
              <h2 className="text-xl font-bold">My orders</h2>
              <div className="mt-4 space-y-3">
                {orders.length === 0 && <p className="text-sm text-slate-500">You have no orders yet.</p>}
                {orders.map(order => (
                  <div key={order.id} className="rounded-lg border p-4">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-semibold">Order {order.id}</span>
                      <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700">{order.status}</span>
                    </div>
                    <p className="mt-2 text-sm text-slate-600">Total: Rs. {Number(order.total).toFixed(2)}</p>
                    <p className="mt-1 text-xs text-slate-500">{order.items?.length || 0} item(s) | {new Date(order.createdAt).toLocaleString()}</p>
                    {order.payment && <p className="mt-1 text-xs text-slate-500">Payment: {order.payment.status}</p>}
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {user.role === "SELLER" && (
          <>
            <section className={cardClass}>
              <h2 className="text-xl font-bold">Seller overview</h2>
              {profile ? (
                <>
                  <p className="mt-2 text-sm text-slate-600">Store: {profile.seller?.storeName}</p>
                  <p className="mt-1 text-sm text-slate-600">Approval status: <strong>{profile.seller?.status}</strong></p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-lg bg-slate-50 p-4"><p className="text-sm text-slate-500">Products</p><p className="text-2xl font-black">{profile.metrics?.productCount ?? 0}</p></div>
                    <div className="rounded-lg bg-slate-50 p-4"><p className="text-sm text-slate-500">Active products</p><p className="text-2xl font-black">{profile.metrics?.activeProductCount ?? 0}</p></div>
                    <div className="rounded-lg bg-slate-50 p-4"><p className="text-sm text-slate-500">Orders</p><p className="text-2xl font-black">{profile.metrics?.orderCount ?? 0}</p></div>
                  </div>
                </>
              ) : <p className="mt-2 text-sm text-slate-500">Seller profile unavailable.</p>}
            </section>

            <section className={cardClass}>
              <h2 className="text-xl font-bold">Create product</h2>
              {profile?.seller?.status !== "APPROVED" ? (
                <p className="mt-3 text-sm text-amber-700">Your seller account must be approved before you can list products.</p>
              ) : (
                <form onSubmit={createProduct} className="mt-4 grid gap-3 sm:grid-cols-2">
                  <input className={inputClass} required placeholder="Product title" value={productForm.title} onChange={e => setProductForm(p => ({...p, title:e.target.value}))} />
                  <input className={inputClass} placeholder="URL slug (optional)" value={productForm.slug} onChange={e => setProductForm(p => ({...p, slug:e.target.value}))} />
                  <input className={inputClass} required placeholder="SKU (unique)" value={productForm.sku} onChange={e => setProductForm(p => ({...p, sku:e.target.value}))} />
                  <input className={inputClass} required placeholder="Category UUID" value={productForm.categoryId} onChange={e => setProductForm(p => ({...p, categoryId:e.target.value}))} />
                  <input className={inputClass} required placeholder="Variant name" value={productForm.variantName} onChange={e => setProductForm(p => ({...p, variantName:e.target.value}))} />
                  <input className={inputClass} required type="number" min="0.01" step="0.01" placeholder="Price" value={productForm.price} onChange={e => setProductForm(p => ({...p, price:e.target.value}))} />
                  <input className={inputClass} required type="number" min="0" step="1" placeholder="Initial stock" value={productForm.initialStock} onChange={e => setProductForm(p => ({...p, initialStock:e.target.value}))} />
                  <textarea className={`${inputClass} sm:col-span-2`} placeholder="Product description" value={productForm.description} onChange={e => setProductForm(p => ({...p, description:e.target.value}))} />
                  <button disabled={busy} className={`${buttonClass} sm:col-span-2`}>Create product</button>
                </form>
              )}
              <p className="mt-3 text-xs text-slate-500">Find the category UUID from the public category API: GET /api/categories.</p>
            </section>

            <section className={cardClass}>
              <h2 className="text-xl font-bold">My products</h2>
              <div className="mt-4 space-y-3">
                {products.map(product => (
                  <div key={product.id} className="rounded-lg border p-4">
                    <div className="flex flex-wrap justify-between gap-2">
                      <strong>{product.title}</strong>
                      <span className="text-xs font-bold">{product.status}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{product.category?.name} | {product.id}</p>
                    {product.variants?.map((variant: Row) => (
                      <p key={variant.id} className="mt-2 text-sm text-slate-600">
                        {variant.name} | SKU: {variant.sku} | Rs. {Number(variant.price).toFixed(2)} | Stock: {variant.inventory?.quantity ?? 0} | Reserved: {variant.inventory?.reserved ?? 0}
                      </p>
                    ))}
                  </div>
                ))}
                {products.length === 0 && <p className="text-sm text-slate-500">No products found.</p>}
              </div>
            </section>

            <section className={cardClass}>
              <h2 className="text-xl font-bold">Seller orders</h2>
              <div className="mt-4 space-y-3">
                {orders.map(order => (
                  <div key={order.id} className="rounded-lg border p-4">
                    <p className="font-semibold">{order.id}</p>
                    <p className="mt-1 text-sm text-slate-600">Customer: {order.user?.name} | Status: {order.status}</p>
                    {order.items?.map((item: Row) => <p key={item.id} className="mt-1 text-xs text-slate-500">{item.productTitle || item.variant?.product?.title} x {item.quantity}</p>)}
                  </div>
                ))}
                {orders.length === 0 && <p className="text-sm text-slate-500">No orders found.</p>}
              </div>
            </section>
          </>
        )}

        {user.role === "ADMIN" && (
          <>
            <section className={cardClass}>
              <h2 className="text-xl font-bold">Pending seller applications</h2>
              <div className="mt-4 space-y-3">
                {applications.map(seller => (
                  <div key={seller.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
                    <div>
                      <p className="font-semibold">{seller.storeName}</p>
                      <p className="text-sm text-slate-500">{seller.user?.name} | {seller.user?.email}</p>
                      <p className="text-xs text-slate-400">Application: {seller.id}</p>
                    </div>
                    <div className="flex gap-2">
                      <button disabled={busy} onClick={() => reviewSeller(seller.id, "APPROVED")} className="rounded-lg bg-green-600 px-3 py-2 text-xs font-bold text-white">Approve</button>
                      <button disabled={busy} onClick={() => reviewSeller(seller.id, "REJECTED")} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white">Reject</button>
                    </div>
                  </div>
                ))}
                {applications.length === 0 && <p className="text-sm text-slate-500">No pending applications.</p>}
              </div>
            </section>

            <section className={cardClass}>
              <h2 className="text-xl font-bold">Marketplace inventory overview</h2>
              <div className="mt-4 space-y-2">
                {inventory.map(item => (
                  <div key={item.id} className="rounded-lg border p-3 text-sm">
                    <p className="font-semibold">{item.productTitle} - {item.sku}</p>
                    <p className="text-slate-500">Quantity: {item.quantity} | Reserved: {item.reserved} | Available: {item.available}</p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {user.role === "WAREHOUSE" && (
          <>
            <section className={cardClass}>
              <h2 className="text-xl font-bold">Inventory management</h2>
              <div className="mt-4 space-y-4">
                {inventory.map(item => (
                  <div key={item.id} className="rounded-lg border p-4">
                    <div className="flex flex-wrap justify-between gap-2">
                      <div>
                        <p className="font-semibold">{item.productTitle}</p>
                        <p className="text-xs text-slate-500">{item.variantName} | {item.sku}</p>
                      </div>
                      <div className="text-right text-sm">
                        <p>Stock: <strong>{item.quantity}</strong></p>
                        <p>Reserved: {item.reserved} | Available: {item.available}</p>
                      </div>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                      <input className={inputClass} type="number" min={item.reserved} value={adjustments[item.variantId] ?? String(item.quantity)} onChange={e => setAdjustments(p => ({...p, [item.variantId]:e.target.value}))} />
                      <input className={inputClass} placeholder="Reason for adjustment" value={reasons[item.variantId] ?? ""} onChange={e => setReasons(p => ({...p, [item.variantId]:e.target.value}))} />
                      <button disabled={busy} onClick={() => adjustStock(item.variantId)} className={buttonClass}>Update stock</button>
                    </div>
                  </div>
                ))}
                {inventory.length === 0 && <p className="text-sm text-slate-500">No inventory records.</p>}
              </div>
            </section>

            <section className={cardClass}>
              <h2 className="text-xl font-bold">Fulfillment orders</h2>
              <div className="mt-4 space-y-3">
                {orders.map(order => (
                  <div key={order.id} className="rounded-lg border p-4">
                    <p className="break-all font-semibold">{order.id}</p>
                    <p className="mt-1 text-sm text-slate-600">Status: {order.status} | Payment: {order.payment?.status || "N/A"}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {order.status === "CONFIRMED" && <button disabled={busy} onClick={() => updateFulfillment(order.id, "PROCESSING")} className={buttonClass}>Start processing</button>}
                      {order.status === "PROCESSING" && <button disabled={busy} onClick={() => updateFulfillment(order.id, "SHIPPED")} className={buttonClass}>Mark shipped</button>}
                      {order.status === "SHIPPED" && <button disabled={busy} onClick={() => updateFulfillment(order.id, "DELIVERED")} className={buttonClass}>Mark delivered</button>}
                    </div>
                    {order.items?.map((item: Row) => <p key={item.id} className="mt-2 text-xs text-slate-500">{item.productTitle || item.variant?.product?.title} x {item.quantity}</p>)}
                  </div>
                ))}
                {orders.length === 0 && <p className="text-sm text-slate-500">No orders awaiting fulfillment.</p>}
              </div>
            </section>
          </>
        )}

        {user.role === "SUPPORT" && (
          <section className={cardClass}>
            <h2 className="text-xl font-bold">Order refund operations</h2>
            <p className="mt-2 text-sm text-slate-500">Process a sandbox refund for an eligible confirmed order with a successful payment.</p>
            <form onSubmit={processRefund} className="mt-4 space-y-3">
              <input className={inputClass} required placeholder="Order UUID" value={refundOrderId} onChange={e => setRefundOrderId(e.target.value)} />
              <textarea className={inputClass} placeholder="Refund reason (optional)" maxLength={500} value={refundReason} onChange={e => setRefundReason(e.target.value)} />
              <button disabled={busy} className={buttonClass}>Process sandbox refund</button>
            </form>
          </section>
        )}

        {(user.role === "WAREHOUSE" || user.role === "ADMIN") && (
          <section className={cardClass}>
            <h2 className="text-xl font-bold">Inventory movement audit</h2>
            <div className="mt-4 max-h-96 space-y-2 overflow-auto">
              {movements.map(movement => (
                <div key={movement.id} className="rounded-lg border p-3 text-sm">
                  <p className="font-semibold">{movement.variant?.product?.title || "Product"} | {movement.type}</p>
                  <p className="text-slate-500">SKU: {movement.variant?.sku} | Quantity change: {movement.quantityDelta} | Reserved change: {movement.reservedDelta}</p>
                  <p className="text-xs text-slate-400">{movement.reference || "No reference"} | {new Date(movement.createdAt).toLocaleString()}</p>
                </div>
              ))}
              {movements.length === 0 && <p className="text-sm text-slate-500">No inventory movements found.</p>}
            </div>
          </section>
        )}

        <div className="flex justify-end">
          <button disabled={busy} onClick={() => loadDashboard(user.role)} className="rounded-lg border bg-white px-5 py-3 text-sm font-semibold shadow-sm">
            Refresh dashboard
          </button>
        </div>
      </div>
    </main>
  );
}


