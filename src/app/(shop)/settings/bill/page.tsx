import type { Metadata } from "next";
import QR from "qrcode";
import { need } from "@/server/core";
import { Page } from "@/ui/parts";
import { SettingTabs } from "../tabs";
import { Designer } from "./designer";

export const metadata: Metadata = { title: "Bill design" };
export default async function BillDesign() {
  const { set } = await need("settings");
  const qr = `data:image/svg+xml,${encodeURIComponent(await QR.toString("This is only a sample", { type: "svg", margin: 0 }))}`;
  return <Page title="Settings" top={<SettingTabs at={1} />}><Designer set={set} qr={qr} /></Page>;
}
