import { one } from "@/lib/db";

// Screenshots of a business's current website. Admin-only (not in the middleware's public list).
export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = Number(u.searchParams.get("id"));
  const kind = u.searchParams.get("kind") === "mobile" ? "mobile" : "desktop";
  const r = await one<{ data: string }>("SELECT data FROM shots WHERE business_id=? AND kind=?", [id, kind]);
  if (!r) return new Response("No screenshot yet", { status: 404 });
  return new Response(Buffer.from(r.data, "base64"), {
    headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=3600" },
  });
}
