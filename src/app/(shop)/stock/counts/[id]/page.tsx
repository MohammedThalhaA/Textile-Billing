import { redirect } from "next/navigation";
export default async function OneCount({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/stock/counts?id=${Number((await params).id) || ""}`);
}
