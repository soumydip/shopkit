"use client";

import { use } from "react";
import { useProductById } from "@/hooks/useSeller";
import { ProductForm } from "@/components/seller/ProductForm";
import { Skeleton } from "@/components/ui/skeleton";

export default function EditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { data: product, isLoading } = useProductById(id);

  if (isLoading) {
    return <Skeleton className="h-96 w-full rounded-xl" />;
  }

  return <ProductForm initialProduct={product} />;
}