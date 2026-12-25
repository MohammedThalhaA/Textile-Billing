import { drawing } from "@/ui/art";
/** Drawing of a piece of clothing. It never changes, so browsers keep it. */
export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  return new Response(drawing(decodeURIComponent(name), new URL(req.url).searchParams.has("hang")), {
    headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=31536000, immutable" },
  });
}
