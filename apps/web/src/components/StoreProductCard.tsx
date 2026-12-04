"use client";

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
    };
  }>;
};

export default function StoreProductCard({ product }: { product: Product }) {
  const variant = product.variants?.[0];
  const inventory = variant?.inventory;

  const available = Math.max(
    0,
    (inventory?.quantity ?? 0) - (inventory?.reserved ?? 0)
  );

  function addToCart() {
    if (!variant || available <= 0) return;

    const existing = JSON.parse(
      localStorage.getItem("marketsphere_cart") || "[]"
    );

    const found = existing.find(
      (item: { variantId: string }) => item.variantId === variant.id
    );

    if (found) {
      if (found.quantity >= available) {
        alert("Maximum available stock reached.");
        return;
      }
      found.quantity += 1;
    } else {
      existing.push({
        variantId: variant.id,
        title: product.title,
        price: Number(variant.price),
        quantity: 1,
      });
    }

    localStorage.setItem("marketsphere_cart", JSON.stringify(existing));
    alert("Product added to cart.");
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
          disabled={!variant || available <= 0}
          onClick={addToCart}
          className="mt-5 w-full rounded-xl bg-indigo-600 px-4 py-3 font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {available > 0 ? "Add to Cart" : "Unavailable"}
        </button>
      </div>
    </article>
  );
}
