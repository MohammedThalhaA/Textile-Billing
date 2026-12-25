import type { MetadataRoute } from "next";
import { settings } from "@/server/core";
export const dynamic = "force-dynamic";
/** So that a phone can put the shop on its start screen like an app */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { shop } = await settings();
  return {
    name: shop.name, short_name: shop.name.slice(0, 12), start_url: "/", display: "standalone", background_color: "#ffffff", theme_color: "#1b1e29",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512-full.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
