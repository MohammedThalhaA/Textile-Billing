import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { settings } from "@/server/core";
import { Effects } from "@/ui/side";
import "@/styles/kit/theme.css";
import "@/styles/kit/motion.css";
import "@/styles/kit/software.css";
import "@/styles/shop.css";
import "@/styles/app.css";
import "@/styles/paper.css";
import "@/styles/counter.css";
import "@/styles/alive.css";

/** Every page shows the shop as it is now, so none is made while the software is built */
export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const { shop } = await settings();
  return { title: { default: shop.name, template: `%s, ${shop.name}` }, appleWebApp: { capable: true, title: shop.name }, icons: { icon: "/icon.svg", apple: "/icon-180.png" } };
}
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#1b1e29" };

/** Before the first paint: movement on, and the side dashboard as it was left */
const first = `(function(d){var m,s;try{m=localStorage.getItem("movement");s=localStorage.getItem("dash")}catch(e){}d.motion=m||"on";if(s)d.dash=s=="shown"?s:"icons";setTimeout(function(){if(!d.ready)d.motion="off"},6000)})(document.documentElement.dataset)`;

export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: first }} /></head>
      <body>
        {children}
        <Effects />
      </body>
    </html>
  );
}
