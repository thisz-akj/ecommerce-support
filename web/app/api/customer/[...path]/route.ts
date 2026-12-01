import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const endpoint = path.join("/");
  const allowed = (request.method === "GET" && (["me", "orders"].includes(endpoint) || /^orders\/FT-[A-F0-9]+$/.test(endpoint))) ||
    (request.method === "POST" && ["register", "login", "logout", "chat", "exchanges/confirm", "payments/start", "payments/resume", "payments/verify", "payments/status", "payments/cancel"].includes(endpoint));
  if (!allowed) return NextResponse.json({ detail: "Not found" }, { status: 404 });
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (!origin || new URL(origin).host !== host) {
      return NextResponse.json({ detail: "Request origin is not allowed" }, { status: 403 });
    }
  }
  const jar = await cookies();
  const token = jar.get("customer_session")?.value;
  try {
    const upstream = await fetch(`${process.env.SUPPORT_API_URL ?? "http://127.0.0.1:8000"}/customer/${endpoint}`, {
      method: request.method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: request.method === "GET" ? undefined : await request.text(),
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    const data = await upstream.json();
    const response = NextResponse.json(["login", "register"].includes(endpoint) && upstream.ok ? { ok: true } : data, { status: upstream.status });
    response.headers.set("Cache-Control", "no-store");
    if (["login", "register"].includes(endpoint) && upstream.ok) {
      response.cookies.set("customer_session", data.token, {
        httpOnly: true, sameSite: "strict", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 28800,
      });
    }
    if ((endpoint === "logout" && upstream.ok) || upstream.status === 401) response.cookies.delete("customer_session");
    return response;
  } catch {
    return NextResponse.json({ detail: "Account service unavailable. Please try again." }, { status: 503 });
  }
}
export { handle as GET, handle as POST };
