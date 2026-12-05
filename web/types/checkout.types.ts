import { PaymentMethod, ShippingAddress } from "./payment.types";

export interface CartItem {
  id: string;
  product_id: string;
  name: string;
  slug: string;
  price: number;
  discount_price?: number | null;
  stock: number;
  image: string;
  quantity: number;
}

export interface CartSummary {
  items: CartItem[];
  totalItems: number;
  originalTotal: number;
  totalDiscount: number;
  finalTotal: number;
}

export interface OrderItem {
  id: string;
  order_id?: string;
  product_id: string;
  category_name?: string;
  product_name: string;
  product_slug?: string;
  sku?: string;
  product_image?: string;
  image?: string;
  attributes?: Record<string, string>;
  unit_price?: number;
  price?: number;
  quantity: number;
  total_price?: number;
}

export interface Order {
  id: string;
  order_number?: string;
  user_id?: string;
  status: string;
  payment_method: PaymentMethod | string;
  payment_status: string;
  subtotal?: number;
  discount_amount?: number;
  shipping_charge?: number;
  total_amount: number;
  shipping_address: ShippingAddress;
  items?: OrderItem[];
  created_at: string;
  updated_at?: string;
}
