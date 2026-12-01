import { NextResponse } from "next/server";
export async function GET() {
  try {
    const response = await fetch(`${process.env.SUPPORT_API_URL ?? "http://127.0.0.1:8000"}/products`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error("Catalog unavailable");
    return NextResponse.json(await response.json(), { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ detail: "Catalog unavailable" }, { status: 503 }); }
}
