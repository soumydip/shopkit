"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowLeft,
  ImagePlus,
  Plus,
  Trash2,
  X,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import {
  useCategories,
  useCreateProduct,
  useUpdateProduct,
  compressImageWithStats,
  uploadSingleImage,
  deleteUploadedImage,
} from "@/hooks/useSeller";
import { Category, Product } from "@/types/product.types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const productSchema = z.object({
  name: z.string().min(3, "Product name must be at least 3 characters"),
  sku: z.string().min(2, "SKU is required"),
  category_id: z.string().min(1, "Please select a category"),
  price: z.coerce.number().positive("Price must be greater than 0"),
  discount_price: z.coerce
    .number()
    .min(0, "Discount price cannot be negative")
    .optional(),
  stock: z.coerce.number().int().min(0, "Stock cannot be negative"),
  description: z.string().min(10, "Description must be at least 10 characters"),
});

type ProductFormInput = z.input<typeof productSchema>;
type ProductFormValues = z.output<typeof productSchema>;

interface AttributePair {
  key: string;
  value: string;
}

type UploadStatus = "compressing" | "uploading" | "done" | "error";

interface UploadQueueItem {
  id: string;
  rawFile: File;
  previewUrl: string;
  uploadedUrl?: string;
  originalSize: number;
  compressedSize?: number;
  status: UploadStatus;
}

interface CategoryOption {
  category: Category;
  depth: number;
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "of",
  "in",
  "a",
  "an",
]);

function buildSkuFromDetails(
  productName: string,
  attributes: AttributePair[],
): string {
  const nameTokens = productName
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 0 && !STOP_WORDS.has(word.toLowerCase()))
    .slice(0, 3)
    .map((word, idx) => word.slice(0, idx === 0 ? 4 : 3));

  const attrTokens = attributes
    .map((attr) => attr.value.trim())
    .filter(Boolean)
    .slice(0, 2)
    .map((val) =>
      val
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 4),
    )
    .filter(Boolean);

  const uniqueSuffix = Math.random().toString(36).substring(2, 5).toUpperCase();

  return [...nameTokens, ...attrTokens, uniqueSuffix].join("-");
}

function buildCategoryTree(categories: Category[]): CategoryOption[] {
  const map = new Map<string, Category>();
  categories.forEach((c) => map.set(c.id, c));

  const childrenMap = new Map<string | null, Category[]>();
  categories.forEach((c) => {
    const pid = c.parent_id && map.has(c.parent_id) ? c.parent_id : null;
    const list = childrenMap.get(pid) ?? [];
    list.push(c);
    childrenMap.set(pid, list);
  });

  const result: CategoryOption[] = [];
  const visited = new Set<string>();

  function traverse(parentId: string | null, depth: number) {
    const nodes = childrenMap.get(parentId) ?? [];
    for (const node of nodes) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      result.push({ category: node, depth });
      traverse(node.id, depth + 1);
    }
  }

  traverse(null, 0);
  return result;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ProductForm({ initialProduct }: { initialProduct?: Product }) {
  const router = useRouter();
  const isEdit = Boolean(initialProduct);

  const { data: categories } = useCategories();
  const { mutateAsync: createProduct, isPending: isCreating } =
    useCreateProduct();
  const { mutateAsync: updateProduct, isPending: isUpdating } =
    useUpdateProduct();

  const [existingImages, setExistingImages] = useState<string[]>(
    initialProduct?.images ?? [],
  );
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [attributes, setAttributes] = useState<AttributePair[]>([
    { key: "color", value: "" },
  ]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<ProductFormInput, unknown, ProductFormValues>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      name: initialProduct?.name ?? "",
      sku: initialProduct?.sku ?? "",
      category_id: initialProduct?.category_id ?? "",
      price: initialProduct?.price ?? 0,
      discount_price: initialProduct?.discount_price ?? 0,
      stock: initialProduct?.stock ?? 10,
      description: initialProduct?.description ?? "",
    },
  });

  const categoryList = useMemo(() => categories ?? [], [categories]);
  const categoryTree = useMemo(
    () => buildCategoryTree(categoryList),
    [categoryList],
  );

  const watchedName = watch("name");
  const watchedCategoryId = watch("category_id");

  const selectedCategoryPath = useMemo(() => {
    if (typeof watchedCategoryId !== "string" || !watchedCategoryId) return "";
    const map = new Map<string, Category>();
    categoryList.forEach((c) => map.set(c.id, c));

    const names: string[] = [];
    const visited = new Set<string>();
    let current = map.get(watchedCategoryId);

    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      names.unshift(current.name);
      current = current.parent_id ? map.get(current.parent_id) : undefined;
    }

    return names.length > 1 ? names.join(" › ") : "";
  }, [watchedCategoryId, categoryList]);

  useEffect(() => {
    if (initialProduct) {
      reset({
        name: initialProduct.name,
        sku: initialProduct.sku ?? "",
        category_id: initialProduct.category_id,
        price: initialProduct.price,
        discount_price: initialProduct.discount_price ?? 0,
        stock: initialProduct.stock,
        description: initialProduct.description,
      });
      setExistingImages(initialProduct.images ?? []);
      if (initialProduct.attributes) {
        const entries = Object.entries(initialProduct.attributes).map(
          ([key, value]) => ({ key, value }),
        );
        setAttributes(entries.length > 0 ? entries : [{ key: "", value: "" }]);
      }
    }
  }, [initialProduct, reset]);

  const handleGenerateSku = () => {
    const cleanName = typeof watchedName === "string" ? watchedName.trim() : "";
    if (cleanName.length < 2) {
      toast.error("Please enter a product title first to generate SKU");
      return;
    }

    const generated = buildSkuFromDetails(cleanName, attributes);
    setValue("sku", generated, { shouldValidate: true, shouldDirty: true });
    toast.success(`SKU generated: ${generated}`);
  };

  // সিঙ্গেল ইমেজ কমপ্রেস ও আপলোড করার ফাংশন
  const processSingleUpload = async (itemId: string, rawFile: File) => {
    setUploadQueue((prev) =>
      prev.map((item) =>
        item.id === itemId ? { ...item, status: "compressing" } : item,
      ),
    );

    try {
      const { file: compressedFile, compressedSize } =
        await compressImageWithStats(rawFile);

      setUploadQueue((prev) =>
        prev.map((item) =>
          item.id === itemId
            ? { ...item, status: "uploading", compressedSize }
            : item,
        ),
      );

      const url = await uploadSingleImage(compressedFile);

      setUploadQueue((prev) =>
        prev.map((item) =>
          item.id === itemId
            ? { ...item, status: "done", uploadedUrl: url }
            : item,
        ),
      );
    } catch {
      setUploadQueue((prev) =>
        prev.map((item) =>
          item.id === itemId ? { ...item, status: "error" } : item,
        ),
      );
    }
  };

  // ফাইল সিলেক্ট করার সাথে সাথেই প্যারালাল আপলোড শুরু
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    const totalCount =
      existingImages.length + uploadQueue.length + files.length;
    if (totalCount > 5) {
      toast.error("Maximum 5 images allowed per product");
      return;
    }

    const newItems: UploadQueueItem[] = files.map((file) => ({
      id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      rawFile: file,
      previewUrl: URL.createObjectURL(file),
      originalSize: file.size,
      status: "compressing",
    }));

    setUploadQueue((prev) => [...prev, ...newItems]);

    await Promise.all(
      newItems.map((item) => processSingleUpload(item.id, item.rawFile)),
    );
  };

  const removeQueueItem = async (item: UploadQueueItem) => {
    URL.revokeObjectURL(item.previewUrl);
    setUploadQueue((prev) => prev.filter((q) => q.id !== item.id));
    if (item.uploadedUrl) {
      await deleteUploadedImage(item.uploadedUrl);
    }
  };

  const removeExistingImage = (url: string) => {
    setExistingImages((prev) => prev.filter((img) => img !== url));
  };

  const updateAttr = (index: number, field: "key" | "value", val: string) => {
    setAttributes((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: val } : item)),
    );
  };

  const isUploadingAny = uploadQueue.some(
    (item) => item.status === "compressing" || item.status === "uploading",
  );
  const hasUploadErrors = uploadQueue.some((item) => item.status === "error");

  const onSubmit = async (values: ProductFormValues) => {
    if (isUploadingAny) {
      toast.info("Please wait until all images finish uploading");
      return;
    }
    if (hasUploadErrors) {
      toast.error("Please retry or remove failed image uploads first");
      return;
    }

    const newlyUploadedUrls = uploadQueue
      .map((item) => item.uploadedUrl)
      .filter((u): u is string => Boolean(u));

    const allImages = [...existingImages, ...newlyUploadedUrls];

    if (allImages.length === 0) {
      toast.error("Please upload at least 1 product image");
      return;
    }

    const attrMap: Record<string, string> = {};
    attributes.forEach(({ key, value }) => {
      if (key.trim() && value.trim()) {
        attrMap[key.trim().toLowerCase()] = value.trim();
      }
    });

    const payload = {
      name: values.name,
      sku: values.sku.trim().toUpperCase(),
      category_id: values.category_id,
      price: values.price,
      discount_price:
        values.discount_price && values.discount_price > 0
          ? values.discount_price
          : null,
      stock: values.stock,
      description: values.description,
      attributes: attrMap,
      images: allImages,
    };

    try {
      if (isEdit && initialProduct) {
        await updateProduct({ productId: initialProduct.id, payload });
      } else {
        await createProduct(payload);
      }
      router.push("/seller/products");
    } catch {
      // Error toast হুক থেকে দেখানো হয়েছে
    }
  };

  const isSubmitting = isCreating || isUpdating;
  const totalImagesCount = existingImages.length + uploadQueue.length;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/seller/products"
          className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to My Products
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">
          {isEdit ? "Edit Product" : "Add New Product"}
        </h1>
      </div>

      <form
        onSubmit={handleSubmit(onSubmit)}
        className="grid grid-cols-1 gap-6 lg:grid-cols-12"
      >
        {/* Left: Core Details */}
        <div className="space-y-6 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Basic Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="name">Product Title</Label>
                  <Input
                    id="name"
                    placeholder="Apple MacBook Air M2 (13-inch)"
                    {...register("name")}
                  />
                  {errors.name && (
                    <p className="text-xs text-destructive">
                      {errors.name.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="sku">SKU Code</Label>
                    <button
                      type="button"
                      onClick={handleGenerateSku}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary transition-colors hover:text-primary/80"
                    >
                      <Wand2 className="h-3 w-3" />
                      Auto-Generate
                    </button>
                  </div>
                  <Input
                    id="sku"
                    placeholder="APPL-MBA-M2-256"
                    className="font-mono uppercase"
                    {...register("sku")}
                  />
                  {errors.sku && (
                    <p className="text-xs text-destructive">
                      {errors.sku.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="category_id">Category / Subcategory</Label>
                  <select
                    id="category_id"
                    {...register("category_id")}
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <option value="">Select Category</option>
                    {categoryTree.map(({ category: cat, depth }) => (
                      <option key={cat.id} value={cat.id}>
                        {depth > 0
                          ? `${"\u00A0\u00A0".repeat(depth)}↳ ${cat.name}`
                          : cat.name}
                      </option>
                    ))}
                  </select>
                  {selectedCategoryPath && (
                    <p className="text-[11px] font-medium text-primary">
                      Path: {selectedCategoryPath}
                    </p>
                  )}
                  {errors.category_id && (
                    <p className="text-xs text-destructive">
                      {errors.category_id.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="description">Product Description</Label>
                <textarea
                  id="description"
                  rows={4}
                  placeholder="Write detailed specifications, highlights, and warranty info..."
                  {...register("description")}
                  className="flex w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                />
                {errors.description && (
                  <p className="text-xs text-destructive">
                    {errors.description.message}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Variant Attributes */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base">
                Specifications / Attributes
              </CardTitle>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1 text-xs"
                onClick={() =>
                  setAttributes((prev) => [...prev, { key: "", value: "" }])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Add Spec
              </Button>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {attributes.map((attr, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <Input
                    placeholder="Key (e.g. color, ram)"
                    value={attr.key}
                    onChange={(e) => updateAttr(idx, "key", e.target.value)}
                  />
                  <Input
                    placeholder="Value (e.g. Midnight, 8GB)"
                    value={attr.value}
                    onChange={(e) => updateAttr(idx, "value", e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                      setAttributes((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Right: Pricing, Stock & Parallel Image Upload */}
        <div className="space-y-6 lg:col-span-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Pricing &amp; Stock</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="price">Regular Price (₹)</Label>
                <Input
                  id="price"
                  type="number"
                  step="0.01"
                  {...register("price")}
                />
                {errors.price && (
                  <p className="text-xs text-destructive">
                    {errors.price.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="discount_price">
                  Offer / Discount Price (₹)
                </Label>
                <Input
                  id="discount_price"
                  type="number"
                  step="0.01"
                  placeholder="Optional"
                  {...register("discount_price")}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="stock">Available Stock</Label>
                <Input id="stock" type="number" {...register("stock")} />
                {errors.stock && (
                  <p className="text-xs text-destructive">
                    {errors.stock.message}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Image Upload with Live Compression & Parallel Progress */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base">
                Product Images ({totalImagesCount}/5)
              </CardTitle>
              <span className="text-[11px] font-medium text-emerald-600">
                Auto WebP Compression
              </span>
            </CardHeader>
            <CardContent className="space-y-4">
              {totalImagesCount < 5 && (
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-muted-foreground/30 p-5 text-center transition-colors hover:border-primary">
                  <ImagePlus className="h-7 w-7 text-muted-foreground" />
                  <span className="mt-2 text-xs font-semibold">
                    Select up to {5 - totalImagesCount} images
                  </span>
                  <span className="mt-0.5 text-[11px] text-muted-foreground">
                    Compresses &amp; uploads in parallel immediately
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              )}

              {(existingImages.length > 0 || uploadQueue.length > 0) && (
                <div className="grid grid-cols-2 gap-3">
                  {/* Existing Saved Images */}
                  {existingImages.map((url) => (
                    <div
                      key={url}
                      className="overflow-hidden rounded-lg border bg-muted/20"
                    >
                      <div className="relative aspect-square">
                        <img
                          src={url}
                          alt="Saved"
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          <CheckCircle2 className="h-3 w-3" />
                          Saved
                        </span>
                        <button
                          type="button"
                          onClick={() => removeExistingImage(url)}
                          className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 text-white hover:bg-black"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}

                  {/* Newly Selected Parallel Upload Queue */}
                  {uploadQueue.map((item) => (
                    <div
                      key={item.id}
                      className="overflow-hidden rounded-lg border bg-muted/20"
                    >
                      <div className="relative aspect-square">
                        <img
                          src={item.previewUrl}
                          alt="Upload preview"
                          className="h-full w-full object-cover"
                        />

                        {(item.status === "compressing" ||
                          item.status === "uploading") && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 p-2 text-center text-white backdrop-blur-[1px]">
                            <Loader2 className="h-5 w-5 animate-spin" />
                            <span className="mt-1 text-[11px] font-semibold">
                              {item.status === "compressing"
                                ? "Compressing..."
                                : "Uploading..."}
                            </span>
                          </div>
                        )}

                        {item.status === "done" && (
                          <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            <CheckCircle2 className="h-3 w-3" />
                            Uploaded
                          </span>
                        )}

                        {item.status === "error" && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center bg-destructive/85 p-2 text-center text-white">
                            <AlertCircle className="h-5 w-5" />
                            <span className="mt-1 text-[11px] font-semibold">
                              Failed
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                processSingleUpload(item.id, item.rawFile)
                              }
                              className="mt-1.5 inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-bold text-destructive"
                            >
                              <RotateCcw className="h-2.5 w-2.5" />
                              Retry
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => removeQueueItem(item)}
                          className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 text-white hover:bg-black"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>

                      {/* Compression Savings Footer */}
                      <div className="border-t bg-background px-2 py-1 text-[10px] text-muted-foreground">
                        {item.compressedSize !== undefined ? (
                          <span className="font-medium text-foreground">
                            {formatBytes(item.originalSize)} →{" "}
                            <span className="text-emerald-600">
                              {formatBytes(item.compressedSize)}
                            </span>
                          </span>
                        ) : (
                          <span>{formatBytes(item.originalSize)}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Button
            type="submit"
            size="lg"
            className="w-full gap-2 font-semibold"
            disabled={isSubmitting || isUploadingAny}
          >
            <Save className="h-4 w-4" />
            {isUploadingAny
              ? "Uploading Images..."
              : isSubmitting
                ? "Saving..."
                : isEdit
                  ? "Update Product"
                  : "Publish Product"}
          </Button>
        </div>
      </form>
    </div>
  );
}
