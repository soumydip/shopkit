"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  MapPin,
  CreditCard,
  Banknote,
  ShieldCheck,
  ArrowLeft,
  Lock,
  ShoppingBag,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useMe } from "@/hooks/useAuth";
import { useCart } from "@/hooks/useCart";
import {
  loadRazorpayScript,
  usePlaceOrder,
  useCreatePaymentOrder,
  useVerifyRazorpayPayment,
} from "@/hooks/useOrders";
import { PaymentMethod } from "@/types/payment.types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

const MAX_ONLINE_PAYMENT_INR = 500000; // ₹5,00,000 Razorpay limit

const checkoutSchema = z.object({
  full_name: z.string().min(2, "Full name is required"),
  phone: z
    .string()
    .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  street: z
    .string()
    .min(5, "House no., building, street, and area are required"),
  city: z.string().min(2, "City is required"),
  state: z.string().min(2, "State is required"),
  postal_code: z.string().regex(/^\d{6}$/, "Enter a valid 6-digit PIN code"),
  country: z.string().min(2, "Country is required"),
});

type CheckoutFormValues = z.infer<typeof checkoutSchema>;

export function CheckoutView() {
  const router = useRouter();
  const { data: user } = useMe();
  const { data: cart, isLoading: isCartLoading } = useCart();
  const { mutateAsync: placeOrder, isPending: isPlacing } = usePlaceOrder();
  const { mutateAsync: createPaymentOrder, isPending: isInitiatingPayment } =
    useCreatePaymentOrder();
  const { mutateAsync: verifyPayment, isPending: isVerifying } =
    useVerifyRazorpayPayment();

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("razorpay");
  const [orderCompleted, setOrderCompleted] = useState(false);

  const totalAmount = cart?.finalTotal ?? 0;
  const exceedsOnlineLimit = totalAmount > MAX_ONLINE_PAYMENT_INR;
  const activePaymentMethod: PaymentMethod = exceedsOnlineLimit
    ? "cod"
    : paymentMethod;

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<CheckoutFormValues>({
    resolver: zodResolver(checkoutSchema),
    defaultValues: {
      full_name: "",
      phone: "",
      street: "",
      city: "",
      state: "West Bengal",
      postal_code: "",
      country: "India",
    },
  });

  useEffect(() => {
    if (user?.name) {
      setValue("full_name", user.name);
    }
  }, [user, setValue]);

  const isSubmitting = isPlacing || isInitiatingPayment || isVerifying;

  if (isCartLoading) {
    return (
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <Skeleton className="h-80 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
        </div>
        <div className="lg:col-span-4">
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const items = cart?.items ?? [];

  if (items.length === 0 && !orderCompleted) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center rounded-2xl border border-dashed bg-muted/20 px-4 py-16 text-center">
        <ShoppingBag className="h-12 w-12 text-muted-foreground" />
        <h2 className="mt-4 text-xl font-bold">Your cart is empty</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Add products to your cart before proceeding to checkout.
        </p>
        <Button className="mt-5" onClick={() => router.push("/")}>
          Explore Products
        </Button>
      </div>
    );
  }

  // রিয়েল-টাইম স্টক যাচাই: চেকআউট চলাকালীন অন্য কেউ কিনে নিলে সাথে সাথে ব্লক করবে
  const hasUnavailableItems =
    !orderCompleted &&
    items.some((item) => item.stock <= 0 || item.quantity > item.stock);

  const onSubmit = async (values: CheckoutFormValues) => {
    if (hasUnavailableItems) {
      toast.error(
        "Some items in your cart are no longer available in the requested quantity.",
      );
      return;
    }

    try {
      const orderRes = await placeOrder({
        shipping_address: values,
        payment_method: activePaymentMethod,
      });

      const orderData = orderRes as unknown as Record<string, unknown>;
      const orderObj =
        (orderData?.order as Record<string, unknown>) ?? orderData;
      const orderId = String(orderObj?.id ?? orderData?.order_id ?? "");
      const orderNumber = String(
        orderObj?.order_number ?? orderId.slice(0, 8).toUpperCase(),
      );

      if (activePaymentMethod === "cod") {
        setOrderCompleted(true);
        toast.success("Order placed successfully!");
        router.push("/orders");
        return;
      }

      const payRes = await createPaymentOrder(orderId);
      const payData = payRes as unknown as Record<string, unknown>;

      const razorpayOrderId = String(payData?.razorpay_order_id ?? "");
      const amountInPaise = Number(
        payData?.amount_in_paise ?? Math.round((cart?.finalTotal ?? 0) * 100),
      );
      const keyId = String(
        payData?.razorpay_key_id ??
          process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ??
          "",
      );

      if (!razorpayOrderId || !keyId) {
        setOrderCompleted(true);
        toast.error("Could not get Razorpay order details.");
        router.push("/orders");
        return;
      }

      const sdkLoaded = await loadRazorpayScript();
      if (!sdkLoaded) {
        toast.error("Failed to load Razorpay SDK. Check your connection.");
        return;
      }

      const RazorpayConstructor = (
        window as unknown as {
          Razorpay: new (opts: unknown) => { open: () => void };
        }
      ).Razorpay;

      const rzp = new RazorpayConstructor({
        key: keyId,
        amount: amountInPaise,
        currency: String(payData?.currency ?? "INR"),
        name: "Shopkit",
        description: `Order #${orderNumber}`,
        order_id: razorpayOrderId,
        prefill: {
          name: values.full_name,
          email: user?.email ?? "",
          contact: values.phone,
        },
        theme: {
          color: "#18181b",
        },
        handler: async (paymentResponse: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            await verifyPayment({
              order_id: orderId,
              razorpay_order_id: paymentResponse.razorpay_order_id,
              razorpay_payment_id: paymentResponse.razorpay_payment_id,
              razorpay_signature: paymentResponse.razorpay_signature,
            });
            setOrderCompleted(true);
            toast.success("Payment successful! Your order is confirmed.");
            router.push("/orders");
          } catch {
            setOrderCompleted(true);
            router.push("/orders");
          }
        },
        modal: {
          ondismiss: () => {
            setOrderCompleted(true);
            toast.info("Payment cancelled. You can retry from My Orders.");
            router.push("/orders");
          },
        },
      });

      rzp.open();
    } catch {}
  };

  return (
    <div className="space-y-6">
      {/* Top Back Navigation */}
      <div className="flex items-center justify-between">
        <div>
          <Link
            href="/cart"
            className="mb-1 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Cart
          </Link>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Checkout
          </h1>
        </div>
      </div>

      {/* রিয়েল-টাইম Out of Stock সতর্কবার্তা ব্যানার */}
      {hasUnavailableItems && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <div className="flex items-center gap-2.5 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              One or more items just went out of stock or exceed available
              quantity. Update your cart to place this order.
            </span>
          </div>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => router.push("/cart")}
          >
            Update Cart
          </Button>
        </div>
      )}

      <form
        onSubmit={handleSubmit(onSubmit)}
        className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start"
      >
        {/* Left Column: Address Form + Payment Selection */}
        <div className="space-y-6 lg:col-span-8">
          {/* Shipping Address Card */}
          <Card>
            <CardHeader className="pb-4">
              <CardTitle className="flex items-center gap-2 text-lg">
                <MapPin className="h-5 w-5 text-primary" />
                Delivery Address
              </CardTitle>
            </CardHeader>

            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="full_name">Full Name</Label>
                <Input
                  id="full_name"
                  placeholder="Soumyadip Maity"
                  {...register("full_name")}
                />
                {errors.full_name && (
                  <p className="text-xs text-destructive">
                    {errors.full_name.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="phone">Mobile Number</Label>
                <Input
                  id="phone"
                  type="tel"
                  maxLength={10}
                  placeholder="9876543210"
                  {...register("phone")}
                />
                {errors.phone && (
                  <p className="text-xs text-destructive">
                    {errors.phone.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="street">
                  Street Address (House No., Building, Area)
                </Label>
                <Input
                  id="street"
                  placeholder="Flat 4B, Green Park, Panskura"
                  {...register("street")}
                />
                {errors.street && (
                  <p className="text-xs text-destructive">
                    {errors.street.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="city">City / District</Label>
                <Input id="city" placeholder="Panskura" {...register("city")} />
                {errors.city && (
                  <p className="text-xs text-destructive">
                    {errors.city.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="state">State</Label>
                <Input
                  id="state"
                  placeholder="West Bengal"
                  {...register("state")}
                />
                {errors.state && (
                  <p className="text-xs text-destructive">
                    {errors.state.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="postal_code">Postal / PIN Code</Label>
                <Input
                  id="postal_code"
                  maxLength={6}
                  placeholder="721152"
                  {...register("postal_code")}
                />
                {errors.postal_code && (
                  <p className="text-xs text-destructive">
                    {errors.postal_code.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="country">Country</Label>
                <Input
                  id="country"
                  placeholder="India"
                  {...register("country")}
                />
                {errors.country && (
                  <p className="text-xs text-destructive">
                    {errors.country.message}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Payment Method Card */}
          <Card>
            <CardHeader className="pb-4">
              <CardTitle className="flex items-center gap-2 text-lg">
                <CreditCard className="h-5 w-5 text-primary" />
                Payment Method
              </CardTitle>
            </CardHeader>

            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Online Payment Option with ₹5L Limit Tooltip & Disabled State */}
                <div
                  title={
                    exceedsOnlineLimit
                      ? "Online payment limit is ₹5,00,000 (5L) per order"
                      : undefined
                  }
                  className={cn(
                    "group relative",
                    exceedsOnlineLimit && "cursor-not-allowed",
                  )}
                >
                  <button
                    type="button"
                    disabled={exceedsOnlineLimit}
                    onClick={() => setPaymentMethod("razorpay")}
                    className={cn(
                      "flex h-full w-full items-start gap-3 rounded-xl border-2 p-4 text-left transition-all",
                      exceedsOnlineLimit
                        ? "pointer-events-none border-border bg-muted/40 opacity-50"
                        : activePaymentMethod === "razorpay"
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-muted-foreground/40",
                    )}
                  >
                    <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold">
                        Pay Online (Razorpay)
                      </p>
                      <p className="text-xs text-muted-foreground">
                        UPI, QR Code, Credit/Debit Cards &amp; NetBanking
                      </p>
                      {exceedsOnlineLimit && (
                        <p className="pt-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          Only up to ₹5,00,000 limit
                        </p>
                      )}
                    </div>
                  </button>

                  {/* Custom Hover Tooltip when disabled */}
                  {exceedsOnlineLimit && (
                    <div className="pointer-events-none absolute -top-9 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background opacity-0 shadow-md transition-opacity group-hover:opacity-100">
                      Only ₹5,00,000 (5L) limit allowed for online payment
                    </div>
                  )}
                </div>

                {/* COD Payment Option */}
                <button
                  type="button"
                  onClick={() => setPaymentMethod("cod")}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border-2 p-4 text-left transition-all",
                    activePaymentMethod === "cod"
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-muted-foreground/40",
                  )}
                >
                  <Banknote className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold">
                      Cash on Delivery (COD)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Pay with cash or UPI when your order arrives
                    </p>
                  </div>
                </button>
              </div>

              {exceedsOnlineLimit && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Online payment is disabled because your order total exceeds
                    the <strong>₹5,00,000 (5L)</strong> limit. Switched to{" "}
                    <strong>Cash on Delivery (COD)</strong>.
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Order Summary */}
        <Card className="lg:sticky lg:top-24 lg:col-span-4">
          <CardHeader className="pb-3">
            <CardTitle className="text-base uppercase tracking-wider text-muted-foreground">
              Order Summary ({cart?.totalItems} items)
            </CardTitle>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="max-h-56 space-y-3 overflow-y-auto pr-1">
              {items.map((item) => {
                const unitPrice =
                  item.discount_price !== null &&
                  item.discount_price !== undefined &&
                  item.discount_price < item.price
                    ? item.discount_price
                    : item.price;

                const isOutOfStock = !orderCompleted && item.stock <= 0;
                const exceedsStock =
                  !orderCompleted &&
                  !isOutOfStock &&
                  item.quantity > item.stock;

                return (
                  <div
                    key={item.id}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-lg p-1.5 text-sm transition-colors",
                      isOutOfStock &&
                        "border border-destructive/40 bg-destructive/5",
                      exceedsStock &&
                        "border border-amber-500/40 bg-amber-500/5",
                    )}
                  >
                    <div className="flex items-center gap-2.5 overflow-hidden">
                      <img
                        src={item.image}
                        alt={item.name}
                        className={cn(
                          "h-10 w-10 shrink-0 rounded border object-cover",
                          isOutOfStock && "opacity-50 grayscale",
                        )}
                      />
                      <div className="truncate">
                        <p
                          className={cn(
                            "truncate font-medium",
                            isOutOfStock && "text-muted-foreground",
                          )}
                        >
                          {item.name}
                        </p>
                        <div className="flex items-center gap-2">
                          <p className="text-xs text-muted-foreground">
                            Qty: {item.quantity}
                          </p>
                          {isOutOfStock && (
                            <span className="text-[11px] font-semibold text-destructive">
                              • Out of Stock
                            </span>
                          )}
                          {exceedsStock && (
                            <span className="text-[11px] font-semibold text-amber-600">
                              • Only {item.stock} left
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 font-semibold",
                        isOutOfStock && "text-muted-foreground line-through",
                      )}
                    >
                      ₹{(unitPrice * item.quantity).toLocaleString("en-IN")}
                    </span>
                  </div>
                );
              })}
            </div>

            <Separator />

            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span>₹{cart?.originalTotal.toLocaleString("en-IN")}</span>
              </div>

              {cart && cart.totalDiscount > 0 && (
                <div className="flex justify-between text-emerald-600">
                  <span>Discount</span>
                  <span>− ₹{cart.totalDiscount.toLocaleString("en-IN")}</span>
                </div>
              )}

              <div className="flex justify-between">
                <span className="text-muted-foreground">Shipping</span>
                <span className="font-medium text-emerald-600">FREE</span>
              </div>

              <Separator />

              <div className="flex justify-between text-base font-bold">
                <span>Total Payable</span>
                <span>₹{cart?.finalTotal.toLocaleString("en-IN")}</span>
              </div>
            </div>
          </CardContent>

          <CardFooter className="flex-col gap-3 pt-2">
            <Button
              type="submit"
              size="lg"
              className="w-full gap-2 font-semibold"
              disabled={isSubmitting || hasUnavailableItems}
            >
              <Lock className="h-4 w-4" />
              {hasUnavailableItems
                ? "Item Out of Stock"
                : isSubmitting
                  ? "Processing..."
                  : activePaymentMethod === "razorpay"
                    ? `Pay ₹${cart?.finalTotal.toLocaleString("en-IN")}`
                    : "Place COD Order"}
            </Button>

            <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 text-primary" />
              256-bit SSL Encrypted Checkout
            </p>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
}
