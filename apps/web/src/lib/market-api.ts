const API_BASE_URL =
  process.env.API_INTERNAL_URL ||
  (process.env.NODE_ENV === "production"
    ? "http://api:4002"
    : process.env.NEXT_PUBLIC_API_URL || "http://localhost:4002");

export async function getProducts(): Promise<unknown[]> {
  const response = await fetch(`${API_BASE_URL}/api/products`, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Product API failed: ${response.status}`);
  }

  const payload: unknown = await response.json();

  if (Array.isArray(payload)) return payload;

  if (payload && typeof payload === "object") {
    const data = payload as Record<string, unknown>;

    if (Array.isArray(data.products)) return data.products;
    if (Array.isArray(data.data)) return data.data;
    if (Array.isArray(data.items)) return data.items;
  }

  return [];
}
