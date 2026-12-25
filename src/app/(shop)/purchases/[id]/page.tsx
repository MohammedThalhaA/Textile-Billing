import { redirect } from "next/navigation";
export default async function OnePurchase({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/purchases?id=${Number((await params).id) || ""}`);
}
