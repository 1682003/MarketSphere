import Link from "next/link";
import { getProducts } from "@/lib/market-api";
import StoreProductCard from "@/components/StoreProductCard";

export const instant = false;
type Data = Record<string, unknown>;

function record(value: unknown): Data {
  return value && typeof value === "object"
    ? (value as Data)
    : {};
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : fallback;
}

function ProductCard({ value }: { value: unknown }) {
  const product = record(value);
  const variants = Array.isArray(product.variants)
    ? product.variants
    : [];

  const variant = record(variants[0]);
  const inventory = record(variant.inventory);

  const title = text(product.title, "Unnamed product");
  const description = text(
    product.description,
    "Explore this product on MarketSphere."
  );

  const price = text(
    variant.price ?? product.price,
    "Price unavailable"
  );

  const quantity = Number(inventory.quantity ?? 0);
  const reserved = Number(inventory.reserved ?? 0);
  const available = Math.max(0, quantity - reserved);

  const category = record(product.category);
  const categoryName = text(category.name, "Marketplace");

  return (
    <article className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
      <div className="flex h-40 items-center justify-center bg-gradient-to-br from-indigo-100 to-purple-100">
        <span className="text-5xl">ðŸ“¦</span>
      </div>

      <div className="p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          {categoryName}
        </p>

        <h2 className="mt-2 text-lg font-bold text-gray-900">
          {title}
        </h2>

        <p className="mt-2 min-h-12 text-sm text-gray-500">
          {description}
        </p>

        <div className="mt-4 flex items-center justify-between">
          <span className="text-xl font-bold text-gray-900">
            {price === "Price unavailable" ? price : `â‚¹${price}`}
          </span>

          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              available > 0
                ? "bg-green-100 text-green-700"
                : "bg-red-100 text-red-700"
            }`}
          >
            {available > 0 ? `${available} in stock` : "Out of stock"}
          </span>
        </div>

        <button
          disabled={available <= 0}
          className="mt-5 w-full rounded-xl bg-indigo-600 px-4 py-3 font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {available > 0 ? "Add to Cart â€” Coming Soon" : "Unavailable"}
        </button>
      </div>
    </article>
  );
}

export default async function StorePage() {
  let products: unknown[] = [];
  let error = "";

  try {
    products = await getProducts();
  } catch {
    error = "Unable to connect to the MarketSphere product API.";
  }

  return (
    <main className="min-h-screen bg-gray-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <Link href="/" className="text-2xl font-black text-indigo-700">
            MarketSphere
          </Link>

          <div className="flex items-center gap-5 text-sm font-semibold text-gray-600">
            <Link href="/store" className="hover:text-indigo-600">Products</Link>
            <a href="/account" className="hover:text-indigo-600">Account</a><a href="/cart" className="hover:text-indigo-600">Cart</a>
            <Link href="/dashboard" className="hover:text-indigo-600">
              Dashboard
            </Link>
          </div>
        </div>
      </header>

      <section className="bg-indigo-700 px-6 py-16 text-white">
        <div className="mx-auto max-w-7xl">
          <p className="font-semibold uppercase tracking-widest text-indigo-200">
            Multi-vendor marketplace
          </p>

          <h1 className="mt-4 text-4xl font-black md:text-5xl">
            Discover products.
            <br />
            Shop smarter.
          </h1>

          <p className="mt-4 max-w-xl text-indigo-100">
            Explore products listed by sellers on the MarketSphere platform.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 py-12">
        <div className="mb-8 flex items-end justify-between">
          <div>
            <p className="text-sm font-semibold text-indigo-600">
              MARKETPLACE CATALOG
            </p>
            <h2 className="mt-2 text-3xl font-bold text-gray-900">
              All Products
            </h2>
          </div>

          <p className="text-sm text-gray-500">
            {products.length} products
          </p>
        </div>

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">
            {error} Make sure the backend API is running on port 4002.
          </div>
        ) : products.length === 0 ? (
          <div className="rounded-xl border bg-white p-10 text-center">
            <h3 className="text-xl font-bold text-gray-800">
              No products available
            </h3>
            <p className="mt-2 text-gray-500">
              Products will appear here when they are available in the catalog.
            </p>
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {products.map((product, index) => {
              const item = record(product);
              const key = text(item.id, String(index));

              return (
                <StoreProductCard
                  key={key}
                  product={item as Parameters<typeof StoreProductCard>[0]["product"]}
                />
              );
            })}
          </div>
        )}
      </section>

      <footer className="border-t bg-white px-6 py-8 text-center text-sm text-gray-500">
        MarketSphere â€” Multi-Vendor Commerce Platform
      </footer>
    </main>
  );
}
