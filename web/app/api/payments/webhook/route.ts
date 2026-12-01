import { NextRequest, NextResponse } from "next/server";
export async function POST(request: NextRequest) {
  const body = await request.arrayBuffer();
  if (body.byteLength > 1000000) return new Response("Payload too large", { status: 413 });
  try {
    const response = await fetch(`${process.env.SUPPORT_API_URL ?? "http://127.0.0.1:8000"}/payments/webhook`, {
      method: "POST", body, headers: { "Content-Type": "application/json", "x-razorpay-signature": request.headers.get("x-razorpay-signature") ?? "" },
      signal: AbortSignal.timeout(30000),
    });
    return new Response(await response.text(), { status: response.status, headers: { "Content-Type": "application/json" } });
  } catch { return NextResponse.json({ detail: "Payment service unavailable" }, { status: 503 }); }
}
