"use client";

import { useMemo, useState } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  FolderTree,
  FolderPlus,
  CornerDownRight,
  ImagePlus,
  Loader2,
  X,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import { useMounted } from "@/hooks/useMounted";
import {
  useAdminCategories,
  useCreateCategory,
  useUpdateCategory,
  useDeleteCategory,
  uploadCategoryImage,
} from "@/hooks/admin/useAdmin";
import { Category } from "@/types/product.types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface CategoryNode {
  category: Category;
  depth: number;
  parentName?: string;
  subCount: number;
}

function buildCategoryTree(categories: Category[]): CategoryNode[] {
  const map = new Map<string, Category>();
  categories.forEach((c) => map.set(c.id, c));

  const childrenMap = new Map<string | null, Category[]>();
  categories.forEach((c) => {
    const pid = c.parent_id && map.has(c.parent_id) ? c.parent_id : null;
    const list = childrenMap.get(pid) ?? [];
    list.push(c);
    childrenMap.set(pid, list);
  });

  const result: CategoryNode[] = [];
  const visited = new Set<string>();

  function traverse(parentId: string | null, depth: number) {
    const nodes = childrenMap.get(parentId) ?? [];
    for (const node of nodes) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      const subCount = (childrenMap.get(node.id) ?? []).length;
      result.push({
        category: node,
        depth,
        parentName: node.parent_id ? map.get(node.parent_id)?.name : undefined,
        subCount,
      });
      traverse(node.id, depth + 1);
    }
  }

  traverse(null, 0);
  return result;
}

function getDescendantIds(categories: Category[], rootId: string): Set<string> {
  const excluded = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const c of categories) {
      if (c.parent_id && excluded.has(c.parent_id) && !excluded.has(c.id)) {
        excluded.add(c.id);
        added = true;
      }
    }
  }
  return excluded;
}

export function AdminCategoriesView() {
  const mounted = useMounted();
  const { data: categories, isLoading } = useAdminCategories();
  const { mutateAsync: createCategory, isPending: isCreating } =
    useCreateCategory();
  const { mutateAsync: updateCategory, isPending: isUpdating } =
    useUpdateCategory();
  const { mutate: deleteCategory, isPending: isDeleting } = useDeleteCategory();

  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [isUploadingImg, setIsUploadingImg] = useState(false);

  const categoryList = useMemo(() => categories ?? [], [categories]);
  const categoryTree = useMemo(
    () => buildCategoryTree(categoryList),
    [categoryList],
  );

  const availableParents = useMemo(() => {
    if (!editingCategory) return categoryTree;
    const excluded = getDescendantIds(categoryList, editingCategory.id);
    return categoryTree.filter((node) => !excluded.has(node.category.id));
  }, [categoryList, categoryTree, editingCategory]);

  if (!mounted || isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  const resetForm = () => {
    setEditingCategory(null);
    setName("");
    setParentId("");
    setDescription("");
    setImageUrl("");
  };

  const handleEditClick = (cat: Category) => {
    setEditingCategory(cat);
    setName(cat.name);
    setParentId(cat.parent_id ?? "");
    setDescription(cat.description ?? "");
    setImageUrl(cat.image ?? cat.image_url ?? "");
  };

  const handleAddSubcategoryClick = (parentCat: Category) => {
    setEditingCategory(null);
    setName("");
    setParentId(parentCat.id);
    setDescription("");
    setImageUrl("");
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIsUploadingImg(true);
    try {
      const url = await uploadCategoryImage(file);
      setImageUrl(url);
      toast.success("Category image uploaded");
    } catch {
      toast.error("Failed to upload category image");
    } finally {
      setIsUploadingImg(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error("Category name must be at least 2 characters");
      return;
    }

    const payload = {
      name: name.trim(),
      parent_id: parentId || null,
      description: description.trim(),
      image: imageUrl.trim(),
    };

    try {
      if (editingCategory) {
        await updateCategory({ id: editingCategory.id, payload });
      } else {
        await createCategory(payload);
      }
      resetForm();
    } catch {
    }
  };

  const isSaving = isCreating || isUpdating;
  const selectedParentName = categoryList.find((c) => c.id === parentId)?.name;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Category Management
        </h1>
        <p className="text-sm text-muted-foreground">
          Create top-level categories and nested subcategories across Shopkit
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base">
                {editingCategory
                  ? "Edit Category"
                  : parentId
                    ? "Add Subcategory"
                    : "Add New Category"}
              </CardTitle>
              {(editingCategory || parentId) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetForm}
                  className="h-7 gap-1 px-2 text-xs"
                >
                  <X className="h-3.5 w-3.5" />
                  Reset
                </Button>
              )}
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="cat-parent">Parent Category</Label>
                  <select
                    id="cat-parent"
                    value={parentId}
                    onChange={(e) => setParentId(e.target.value)}
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <option value="">None (Top-level Category)</option>
                    {availableParents.map(({ category: c, depth }) => (
                      <option key={c.id} value={c.id}>
                        {depth > 0 ? `${"— ".repeat(depth)}${c.name}` : c.name}
                      </option>
                    ))}
                  </select>
                  {selectedParentName && (
                    <p className="text-[11px] font-medium text-primary">
                      Will be nested under: {selectedParentName}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cat-name">
                    {parentId ? "Subcategory Name" : "Category Name"}
                  </Label>
                  <Input
                    id="cat-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={
                      parentId
                        ? "e.g. Gaming Laptops, Android Phones"
                        : "e.g. Electronics, Fashion, Home"
                    }
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cat-desc">Description (Optional)</Label>
                  <textarea
                    id="cat-desc"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Short description for this category..."
                    className="flex w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Category Thumbnail (Optional)</Label>
                  {imageUrl ? (
                    <div className="relative h-28 w-28 overflow-hidden rounded-xl border">
                      <img
                        src={imageUrl}
                        alt="Category preview"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setImageUrl("")}
                        className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-muted-foreground/40 p-4 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground">
                      {isUploadingImg ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Uploading...
                        </>
                      ) : (
                        <>
                          <ImagePlus className="h-4 w-4" />
                          Upload Category Icon / Banner
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        disabled={isUploadingImg}
                        onChange={handleImageSelect}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full gap-1.5 font-semibold"
                  disabled={isSaving || isUploadingImg}
                >
                  {editingCategory ? (
                    <>
                      <Check className="h-4 w-4" />
                      {isSaving ? "Updating..." : "Update Category"}
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" />
                      {isSaving
                        ? "Creating..."
                        : parentId
                          ? "Create Subcategory"
                          : "Create Category"}
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-7">
          {categoryTree.length === 0 ? (
            <div className="flex min-h-[35vh] flex-col items-center justify-center rounded-2xl border border-dashed bg-background p-10 text-center">
              <FolderTree className="h-10 w-10 text-muted-foreground" />
              <h3 className="mt-3 text-base font-bold">No categories yet</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Create your first category so sellers can list products under
                it.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {categoryTree.map(
                ({ category: cat, depth, parentName, subCount }) => {
                  const thumb = cat.image ?? cat.image_url;
                  const indentPx = Math.min(depth, 3) * 20;

                  return (
                    <div
                      key={cat.id}
                      style={{ marginLeft: `${indentPx}px` }}
                      className="transition-all"
                    >
                      <Card
                        className={
                          depth > 0
                            ? "border-l-2 border-l-primary/50 bg-muted/15"
                            : ""
                        }
                      >
                        <CardContent className="flex items-center justify-between gap-3 p-3.5">
                          <div className="flex items-center gap-3 overflow-hidden">
                            {depth > 0 && (
                              <CornerDownRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                            )}

                            {thumb ? (
                              <img
                                src={thumb}
                                alt={cat.name}
                                className="h-11 w-11 shrink-0 rounded-lg border object-cover"
                              />
                            ) : (
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                <FolderTree className="h-5 w-5" />
                              </div>
                            )}

                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate font-semibold">
                                  {cat.name}
                                </p>
                                {parentName ? (
                                  <Badge
                                    variant="secondary"
                                    className="text-[10px]"
                                  >
                                    Under {parentName}
                                  </Badge>
                                ) : (
                                  subCount > 0 && (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px]"
                                    >
                                      {subCount}{" "}
                                      {subCount === 1
                                        ? "subcategory"
                                        : "subcategories"}
                                    </Badge>
                                  )
                                )}
                              </div>

                              <p className="text-xs text-muted-foreground">
                                /{cat.slug}
                              </p>
                              {cat.description && (
                                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                  {cat.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              title="Add subcategory under this"
                              onClick={() => handleAddSubcategoryClick(cat)}
                              className="h-8 gap-1 px-2 text-xs"
                            >
                              <FolderPlus className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">Sub</span>
                            </Button>

                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => handleEditClick(cat)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>

                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-8 w-8"
                              disabled={isDeleting}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Delete category "${cat.name}"? Any subcategories or products under it may be affected.`,
                                  )
                                ) {
                                  deleteCategory(cat.id);
                                }
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                  );
                },
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
