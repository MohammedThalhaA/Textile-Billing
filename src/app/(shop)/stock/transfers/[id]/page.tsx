import { redirect } from "next/navigation";
export default async function OneTransfer({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/stock/transfers?id=${(await params).id}`);
}
