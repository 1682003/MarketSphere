"use client";
import { authenticatedFetch } from "@/lib/auth";

import { useState } from "react";

type Product = {
  id: string;
  title: string;
  description?: string;
  category?: { name?: string };
  variants?: Array<{
    id: string;
    price: string | number;
    name?: string;
    inventory?: {
      quantity: number;
      reserved: number;
    } | null;
  }>;
};

const API =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4002";

export default function StoreProductCard({ product }: { product: Product }) {
  const variant = product.variants?.[0];
  const inventory = variant?.inventory;

  const available = Math.max(
    0,
    (inventory?.quantity ?? 0) - (inventory?.reserved ?? 0)
  );

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function addToCart() {
    if (!variant || available <= 0 || busy) return;

    const token = localStorage.getItem("marketsphere_token");

    if (!token) {
      setMessage("Please sign in before adding products to your cart.");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const cartResponse = await authenticatedFetch(`${API}/api/cart`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });

      const cartData = await cartResponse.json();

      if (!cartResponse.ok) {
        throw new Error(cartData.error || "Could not access your cart.");
      }

      const cartItems = cartData.cart?.items || [];

      const existing = cartItems.find(
        (item: { variantId: string; quantity: number }) =>
          item.variantId === variant.id
      );

      const nextQuantity = existing ? existing.quantity + 1 : 1;

      if (nextQuantity > available) {
        throw new Error("Maximum available stock reached.");
      }

      const response = await authenticatedFetch(`${API}/api/cart/items`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          variantId: variant.id,
          quantity: nextQuantity,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Could not add product.");
      }

      setMessage("Product saved to your account cart.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not add product."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
      <div className="flex h-40 items-center justify-center bg-gradient-to-br from-indigo-100 to-purple-100">
        <span className="text-5xl">📦</span>
      </div>

      <div className="p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          {product.category?.name || "Marketplace"}
        </p>

        <h2 className="mt-2 text-lg font-bold text-gray-900">
          {product.title}
        </h2>

        <p className="mt-2 min-h-12 text-sm text-gray-500">
          {product.description || "Explore this product on MarketSphere."}
        </p>

        <div className="mt-4 flex items-center justify-between">
          <span className="text-xl font-bold text-gray-900">
            {variant ? `₹${variant.price}` : "Price unavailable"}
          </span>

          <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold">
            {available > 0 ? `${available} in stock` : "Out of stock"}
          </span>
        </div>

        <button
          disabled={!variant || available <= 0 || busy}
          onClick={addToCart}
          className="mt-5 w-full rounded-xl bg-indigo-600 px-4 py-3 font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {busy ? "Adding..." : available > 0 ? "Add to Cart" : "Unavailable"}
        </button>

        {message && (
          <p className="mt-3 break-words text-xs text-indigo-700" role="status">
            {message}
          </p>
        )}
      </div>
    </article>
  );
}
