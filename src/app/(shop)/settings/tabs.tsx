import { Tabs } from "@/ui/parts";
export const SettingTabs = ({ at }: { at: number }) => <Tabs items={[["Shop", "/settings"], ["Bill design", "/settings/bill"], ["Payments, WhatsApp, devices", "/settings/connect"], ["Modules", "/settings/modules"]].map(([name, href], i) => ({ name, href, on: i === at }))} />;
