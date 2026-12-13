// Public product feeds (no login): the secret token in the URL picks the project.
// google.xml = Google Merchant Center, products.csv = Emalls / other aggregators, products.json = generic.
import { NextRequest, NextResponse } from "next/server";
import { feedCsv, feedGoogle, feedJson, projectForToken } from "@/lib/funnel";
import { projects } from "@/lib/projects";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string; file: string }> }) {
  const { token, file } = await params;
  const p = projectForToken(token, projects());
  if (!p) return new NextResponse("not found", { status: 404 });
  const cache = { "Cache-Control": "public, max-age=1800" };
  if (file === "google.xml") return new NextResponse(feedGoogle(p), { headers: { ...cache, "Content-Type": "application/xml; charset=utf-8" } });
  if (file === "products.csv") return new NextResponse("﻿" + feedCsv(p), { headers: { ...cache, "Content-Type": "text/csv; charset=utf-8" } });
  if (file === "products.json") return NextResponse.json(feedJson(p), { headers: cache });
  return new NextResponse("not found", { status: 404 });
}
