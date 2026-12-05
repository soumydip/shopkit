export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  sku?: string;
  category_id: string;
  seller_id?: string;
  price: number;
  discount_price?: number | null;
  stock: number;
  description: string;
  images?: string[];
  attributes?: Record<string, string>;
  created_at?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  parent_id?: string | null;
  description?: string;
  image?: string;
  image_url?: string;
  is_active?: boolean;
  created_at?: string;
}
