const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4002";

let refreshPromise: Promise<string | null> | null = null;

export function saveSession(data: {
  accessToken: string;
  refreshToken: string;
  user?: unknown;
}) {
  localStorage.setItem("marketsphere_token", data.accessToken);
  localStorage.setItem("marketsphere_refresh_token", data.refreshToken);

  if (data.user) {
    localStorage.setItem("marketsphere_user", JSON.stringify(data.user));
  }
}

export function clearSession() {
  localStorage.removeItem("marketsphere_token");
  localStorage.removeItem("marketsphere_refresh_token");
  localStorage.removeItem("marketsphere_user");
}

export async function refreshSession(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = localStorage.getItem("marketsphere_refresh_token");

    if (!refreshToken) {
      clearSession();
      return null;
    }

    try {
      const response = await fetch(`${API}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });

      if (!response.ok) {
        clearSession();
        return null;
      }

      const data = await response.json();

      if (!data.accessToken || !data.refreshToken) {
        clearSession();
        return null;
      }

      saveSession(data);
      return data.accessToken as string;
    } catch {
      return null;
    }
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

export async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const send = (accessToken: string | null) => {
    const headers = new Headers(init.headers);

    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }

    return fetch(input, { ...init, headers });
  };

  let token = localStorage.getItem("marketsphere_token");
  let response = await send(token);

  if (response.status !== 401) return response;

  token = await refreshSession();

  if (!token) return response;

  return send(token);
}

export async function logoutSession(): Promise<void> {
  const refreshToken = localStorage.getItem("marketsphere_refresh_token");

  try {
    if (refreshToken) {
      await fetch(`${API}/api/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
    }
  } finally {
    clearSession();
    window.location.href = "/account";
  }
}
