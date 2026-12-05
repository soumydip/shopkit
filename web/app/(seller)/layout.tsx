import { SellerShell } from "@/components/seller/SellerShell";

export const instant = false;

export default function SellerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <SellerShell>{children}</SellerShell>;
}