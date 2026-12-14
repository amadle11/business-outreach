import { NextResponse, type NextRequest } from "next/server";
import { getBusiness } from "@/lib/businesses";

// Admin-only (behind login): shows what Google returns for one lead's photos and reviews, to diagnose empty ones.
export async function GET(req: NextRequest) {
  const b = await getBusiness(Number(req.nextUrl.searchParams.get("id")));
  if (!b) return NextResponse.json({ error: "no such lead" }, { status: 404 });
  const key = process.env.GOOGLE_PLACES_API_KEY;
  const out: Record<string, unknown> = {
    place_id: b.place_id,
    stored_photos: b.photos,
    stored_reviews_chars: (b.reviews || "").length,
    has_key: !!key,
  };
  if (key && b.place_id) {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(b.place_id)}`, {
      headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "photos,reviews,rating" },
    });
    const text = await res.text();
    out.details_status = res.status;
    try {
      const j = JSON.parse(text);
      out.photos_returned = j.photos?.length ?? 0;
      out.reviews_returned = j.reviews?.length ?? 0;
      out.rating = j.rating;
      if (!res.ok) out.error = text.slice(0, 600);
    } catch {
      out.error = text.slice(0, 600);
    }
  }
  return NextResponse.json(out);
}
