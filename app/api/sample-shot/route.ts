import { one } from "@/lib/db";

// Preview of a finished sample for the Monday brief. Public, but needs the lead's private token.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const t = u.searchParams.get("t") || "";
  const kind = u.searchParams.get("kind") === "desktop" ? "sample_desktop" : "sample_mobile";
  const r = await one<{ data: string }>(
    "SELECT s.data FROM shots s JOIN businesses b ON b.id=s.business_id WHERE b.token=? AND s.kind=?",
    [t, kind],
  );
  if (!r || !t) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(r.data, "base64"), {
    headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=86400" },
  });
}
