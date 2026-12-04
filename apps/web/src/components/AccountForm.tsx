"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4002";

export default function AccountForm() {
  const router = useRouter();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    setLoading(true);

    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";

      const body =
        mode === "login"
          ? { email, password }
          : { name, email, password, role: "CUSTOMER" };

      const response = await fetch(`${API}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Request failed");
      }

      if (mode === "register") {
        setMessage("Account created successfully. Please log in.");
        setMode("login");
        setPassword("");
        return;
      }

      localStorage.setItem("marketsphere_token", result.accessToken);
      localStorage.setItem("marketsphere_user", JSON.stringify(result.user));

      setMessage("Login successful!");
      router.push("/store");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-5 py-12">
      <div className="w-full max-w-md rounded-3xl border bg-white p-8 shadow-xl">
        <a href="/store" className="text-2xl font-black text-indigo-700">
          MarketSphere
        </a>

        <h1 className="mt-8 text-3xl font-black text-gray-900">
          {mode === "login" ? "Welcome back" : "Create account"}
        </h1>

        <p className="mt-2 text-sm text-gray-500">
          {mode === "login"
            ? "Sign in to continue shopping."
            : "Join MarketSphere as a customer."}
        </p>

        <form onSubmit={submit} className="mt-8 space-y-5">
          {mode === "register" && (
            <div>
              <label className="mb-2 block text-sm font-semibold text-gray-700">
                Full name
              </label>
              <input
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border px-4 py-3 outline-none focus:border-indigo-600"
                placeholder="Your name"
              />
            </div>
          )}

          <div>
            <label className="mb-2 block text-sm font-semibold text-gray-700">
              Email address
            </label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border px-4 py-3 outline-none focus:border-indigo-600"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-gray-700">
              Password
            </label>
            <input
              required
              minLength={mode === "register" ? 8 : 1}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border px-4 py-3 outline-none focus:border-indigo-600"
              placeholder="Enter password"
            />
          </div>

          <button
            disabled={loading}
            className="w-full rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {loading
              ? "Please wait..."
              : mode === "login"
                ? "Sign In"
                : "Create Account"}
          </button>
        </form>

        {message && (
          <p className="mt-5 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-800">
            {message}
          </p>
        )}

        <p className="mt-7 text-center text-sm text-gray-600">
          {mode === "login" ? "New to MarketSphere?" : "Already have an account?"}
          <button
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setMessage("");
            }}
            className="ml-2 font-bold text-indigo-600"
          >
            {mode === "login" ? "Create account" : "Sign in"}
          </button>
        </p>
      </div>
    </main>
  );
}
