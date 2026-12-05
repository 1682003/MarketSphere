"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { authenticatedFetch } from "@/lib/auth";

const API =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4002";

type CartItem = {
  id?: string;
  variantId: string;
  quantity: number;
  variant: {
    id: string;
    name?: string;
    price: string | number;
    inventory?: {
      quantity: number;
      reserved: number;
    } | null;
    product?: {
      title: string;
    };
  };
};

export default function CartPage() {
  const [items, setItems] = useState<CartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("marketsphere_token")
      : null;

  const request = useCallback(
    async (path: string, options: RequestInit = {}) => {
      const accessToken = localStorage.getItem("marketsphere_token");

      const response = await authenticatedFetch(`${API}/api/cart${path}`, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(accessToken
            ? { Authorization: `Bearer ${accessToken}` }
            : {}),
          ...options.headers,
        },
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || `Request failed (${response.status})`);
      }

      return data;
    },
    []
  );

  const loadCart = useCallback(async () => {
    if (!localStorage.getItem("marketsphere_token")) {
      setItems([]);
      setMessage("Please sign in to view your saved cart.");
      setLoading(false);
      return;
    }

    try {
      const data = await request("/");
      setItems(data.cart?.items || []);
      setMessage("");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not load cart."
      );
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void loadCart();
  }, [loadCart]);

  async function updateQuantity(variantId: string, quantity: number) {
    if (quantity < 1 || quantity > 100) return;

    setBusy(true);
    setMessage("");

    try {
      await request("/items", {
        method: "PUT",
        body: JSON.stringify({ variantId, quantity }),
      });
      await loadCart();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not update quantity."
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(variantId: string) {
    setBusy(true);
    setMessage("");

    try {
      await request(`/items/${variantId}`, { method: "DELETE" });
      await loadCart();
      setMessage("Item removed from your cart.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not remove item."
      );
    } finally {
      setBusy(false);
    }
  }

  async function clearCart() {
    setBusy(true);
    setMessage("");

    try {
      await request("/", { method: "DELETE" });
      setItems([]);
      setMessage("Cart cleared successfully.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not clear cart."
      );
    } finally {
      setBusy(false);
    }
  }

  const total = items.reduce(
    (sum, item) => sum + Number(item.variant.price) * item.quantity,
    0
  );

  async function checkout() {
    setMessage("");

    const accessToken = localStorage.getItem("marketsphere_token");

    if (!accessToken) {
      setMessage("Please sign in before checkout.");
      return;
    }

    if (items.length === 0) {
      setMessage("Your cart is empty.");
      return;
    }

    setBusy(true);

    try {
      const response = await authenticatedFetch(`${API}/api/orders/checkout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("marketsphere_token") || accessToken}`,
        },
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          items: items.map((item) => ({
            variantId: item.variantId,
            quantity: item.quantity,
          })),
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Checkout failed.");
      }

      let paymentMessage = "Payment intent could not be created. Contact support with your order ID.";

      try {
        const intent = await authenticatedFetch(`${API}/api/payments/orders/${result.order.id}/intent`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("marketsphere_token") || accessToken}`,
          },
        });

        const intentResult = await intent.json().catch(() => ({}));

        if (intent.ok) {
          paymentMessage = `Sandbox payment intent created. Amount: Rs. ${Number(intentResult.payment.amount).toFixed(2)}. Payment status: ${intentResult.payment.status}.`;
        } else {
          paymentMessage = intentResult.error || paymentMessage;
        }
      } catch {
        paymentMessage = "Order created, but payment intent could not be reached.";
      }

      await request("/", { method: "DELETE" });
      setItems([]);

      setMessage(
        `Order created: ${result.order.id}. ${paymentMessage} This is sandbox payment processing, not a real payment gateway.`
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Checkout failed."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-gray-50 px-6 py-12">
      <div className="mx-auto max-w-4xl">
        <Link href="/store" className="font-bold text-indigo-700">
          ← Continue shopping
        </Link>

        <h1 className="mt-7 text-4xl font-black text-gray-900">
          Shopping Cart
        </h1>

        <p className="mt-2 text-sm text-gray-500">
          Your cart is securely saved to your MarketSphere account.
        </p>

        {loading ? (
          <div className="mt-8 rounded-2xl border bg-white p-10 text-center">
            Loading your cart...
          </div>
        ) : items.length === 0 ? (
          <div className="mt-8 rounded-2xl border bg-white p-10 text-center">
            <p className="text-lg font-semibold text-gray-700">
              Your cart is empty.
            </p>
            <Link
              href="/store"
              className="mt-5 inline-block rounded-xl bg-indigo-600 px-6 py-3 font-bold text-white"
            >
              Explore products
            </Link>
            {!token && (
              <p className="mt-4">
                <Link href="/account" className="font-semibold text-indigo-700">
                  Sign in to your account
                </Link>
              </p>
            )}
          </div>
        ) : (
          <div className="mt-8 space-y-4">
            {items.map((item) => {
              const available = Math.max(
                0,
                (item.variant.inventory?.quantity ?? 0) -
                  (item.variant.inventory?.reserved ?? 0)
              );

              return (
                <div
                  key={item.variantId}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white p-5"
                >
                  <div className="min-w-0">
                    <h2 className="font-bold text-gray-900">
                      {item.variant.product?.title || "Product"}
                    </h2>
                    <p className="mt-1 text-sm text-gray-500">
                      {item.variant.name || "Standard variant"} · ₹
                      {Number(item.variant.price).toFixed(2)}
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      {available} currently available
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      disabled={busy || item.quantity <= 1}
                      onClick={() =>
                        updateQuantity(item.variantId, item.quantity - 1)
                      }
                      className="h-9 w-9 rounded-lg border font-bold disabled:opacity-40"
                      aria-label="Decrease quantity"
                    >
                      −
                    </button>

                    <span className="min-w-6 text-center font-bold">
                      {item.quantity}
                    </span>

                    <button
                      disabled={busy || item.quantity >= Math.min(available, 100)}
                      onClick={() =>
                        updateQuantity(item.variantId, item.quantity + 1)
                      }
                      className="h-9 w-9 rounded-lg border font-bold disabled:opacity-40"
                      aria-label="Increase quantity"
                    >
                      +
                    </button>

                    <button
                      disabled={busy}
                      onClick={() => removeItem(item.variantId)}
                      className="ml-2 font-semibold text-red-600 disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </div>

                  <p className="w-full text-right font-bold text-gray-900">
                    ₹
                    {(Number(item.variant.price) * item.quantity).toFixed(2)}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {items.length > 0 && (
          <div className="mt-8 rounded-2xl border bg-white p-6">
            <div className="flex justify-between text-xl font-black">
              <span>Total</span>
              <span>₹{total.toFixed(2)}</span>
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                onClick={clearCart}
                disabled={busy}
                className="rounded-xl border border-red-200 px-5 py-4 font-bold text-red-600 disabled:opacity-50"
              >
                Clear Cart
              </button>

              <button
                onClick={checkout}
                disabled={busy || loading}
                className="flex-1 rounded-xl bg-indigo-600 px-5 py-4 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {busy ? "Processing..." : "Proceed to Checkout"}
              </button>
            </div>
          </div>
        )}

        {message && (
          <div className="mt-6 break-words rounded-xl bg-indigo-50 p-4 text-sm text-indigo-800">
            {message}
          </div>
        )}
      </div>
    </main>
  );
}
