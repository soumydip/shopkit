import { OrderDetailsView } from "@/components/orders/OrderDetailsView";

export const instant = false;

export default async function OrderDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <OrderDetailsView orderId={id} />;
}