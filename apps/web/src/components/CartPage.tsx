"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type CartItem = {
  variantId: string;
  title: string;
  price: number;
  quantity: number;
};

export default function CartPage() {
  const [items, setItems] = useState<CartItem[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("marketsphere_cart");
      if (saved) setItems(JSON.parse(saved));
    } catch {
      localStorage.removeItem("marketsphere_cart");
    }
  }, []);

  function updateCart(next: CartItem[]) {
    setItems(next);
    localStorage.setItem("marketsphere_cart", JSON.stringify(next));
  }

  function removeItem(id: string) {
    updateCart(items.filter((item) => item.variantId !== id));
  }

  const total = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  async function checkout() {
    setMessage("");

    const token = localStorage.getItem("marketsphere_token");

    if (!token) {
      setMessage("Please sign in before checkout.");
      return;
    }

    if (items.length === 0) {
      setMessage("Your cart is empty.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:4002"}/api/orders/checkout`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            idempotencyKey: crypto.randomUUID(),
            items: items.map((item) => ({
              variantId: item.variantId,
              quantity: item.quantity,
            })),
          }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Checkout failed");
      }

      const order = result.order;

      localStorage.removeItem("marketsphere_cart");
      setItems([]);

      setMessage(
        `Order created successfully. Order ID: ${order.id}. Payment is pending.`
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Checkout failed"
      );
    } finally {
      setLoading(false);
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

        <div className="mt-8 space-y-4">
          {items.length === 0 ? (
            <div className="rounded-2xl border bg-white p-10 text-center">
              <p className="text-lg font-semibold text-gray-700">
                Your cart is empty.
              </p>
              <Link
                href="/store"
                className="mt-5 inline-block rounded-xl bg-indigo-600 px-6 py-3 font-bold text-white"
              >
                Explore products
              </Link>
            </div>
          ) : (
            items.map((item) => (
              <div
                key={item.variantId}
                className="flex items-center justify-between rounded-2xl border bg-white p-5"
              >
                <div>
                  <h2 className="font-bold text-gray-900">{item.title}</h2>
                  <p className="mt-1 text-sm text-gray-500">
                    ₹{item.price} × {item.quantity}
                  </p>
                </div>

                <button
                  onClick={() => removeItem(item.variantId)}
                  className="font-semibold text-red-600"
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>

        {items.length > 0 && (
          <div className="mt-8 rounded-2xl border bg-white p-6">
            <div className="flex justify-between text-xl font-black">
              <span>Total</span>
              <span>₹{total.toFixed(2)}</span>
            </div>

            <button
              onClick={checkout}
              disabled={loading}
              className="mt-6 w-full rounded-xl bg-indigo-600 px-5 py-4 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {loading ? "Processing..." : "Proceed to Checkout"}
            </button>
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
