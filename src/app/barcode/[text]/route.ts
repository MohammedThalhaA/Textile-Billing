import bwipjs from "bwip-js/node";
/** A real Code 128 barcode for tags and slips */
export async function GET(_: Request, { params }: { params: Promise<{ text: string }> }) {
  const text = decodeURIComponent((await params).text).slice(0, 40);
  if (!/^[\x20-\x7e]+$/.test(text)) return new Response(null, { status: 404 });
  const svg = bwipjs.toSVG({ bcid: "code128", text, height: 12, includetext: false, paddingwidth: 0, paddingheight: 0 }).replace("<svg ", '<svg preserveAspectRatio="none" ');
  return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=31536000, immutable" } });
}
