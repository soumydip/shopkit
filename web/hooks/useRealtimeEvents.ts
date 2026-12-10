/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

interface UseRealtimeOptions {
  enabled: boolean;
  onForceLogout?: () => void;
}

interface StockDeltaItem {
  product_id: string;
  quantity: number;
}

export function useRealtimeEvents({
  enabled,
  onForceLogout,
}: UseRealtimeOptions) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [isConnected, setIsConnected] = useState(false);
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!enabled) {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      return;
    }

    const baseURL = (
      process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080/api/v1"
    ).replace(/\/$/, "");
    const streamURL = `${baseURL}/events/stream`;

    const es = new EventSource(streamURL, { withCredentials: true });
    eventSourceRef.current = es;

    const safeParse = (e: Event) => {
      try {
        return JSON.parse((e as MessageEvent).data);
      } catch {
        return null;
      }
    };

    const mutateProductCaches = (transformList: (list: any[]) => any[]) => {
      queryClient.setQueriesData({ queryKey: ["products"] }, (oldData: any) => {
        if (!oldData) return oldData;
        if (Array.isArray(oldData)) return transformList(oldData);
        if (Array.isArray(oldData.products)) {
          return { ...oldData, products: transformList(oldData.products) };
        }
        if (Array.isArray(oldData.pages)) {
          return {
            ...oldData,
            pages: oldData.pages.map((page: any) =>
              Array.isArray(page.products)
                ? { ...page, products: transformList(page.products) }
                : page,
            ),
          };
        }
        return oldData;
      });
    };

    const patchOrderInLists = (orderId: string, patch: Record<string, any>) => {
      for (const key of [["orders"], ["admin-orders"]]) {
        queryClient.setQueriesData({ queryKey: key }, (oldData: any) => {
          if (!oldData) return oldData;
          const mapOrders = (list: any[]) =>
            list.map((o) => (o.id === orderId ? { ...o, ...patch } : o));

          if (Array.isArray(oldData)) return mapOrders(oldData);
          if (Array.isArray(oldData.orders)) {
            return { ...oldData, orders: mapOrders(oldData.orders) };
          }
          return oldData;
        });
      }

      if (orderId) {
        queryClient.setQueryData(["order", orderId], (oldOrder: any) =>
          oldOrder ? { ...oldOrder, ...patch } : oldOrder,
        );
      }
    };

    es.addEventListener("connected", () => {
      setIsConnected(true);
    });

    es.addEventListener("stock.updated", (e) => {
      const parsed = safeParse(e);
      const { action, items } = parsed?.payload ?? {};
      if (!Array.isArray(items) || items.length === 0) return;

      const deltaMap = new Map<string, number>();
      for (const item of items as StockDeltaItem[]) {
        const sign = action === "increment" ? 1 : -1;
        const change = sign * Number(item.quantity || 0);
        deltaMap.set(
          item.product_id,
          (deltaMap.get(item.product_id) ?? 0) + change,
        );
      }

      mutateProductCaches((list) =>
        list.map((p) => {
          const delta = deltaMap.get(p.id);
          if (delta === undefined) return p;
          return { ...p, stock: Math.max(0, (p.stock ?? 0) + delta) };
        }),
      );

      queryClient.setQueriesData(
        { queryKey: ["product-slug"] },
        (oldProd: any) => {
          if (!oldProd?.id) return oldProd;
          const delta = deltaMap.get(oldProd.id);
          if (delta === undefined) return oldProd;
          return {
            ...oldProd,
            stock: Math.max(0, (oldProd.stock ?? 0) + delta),
          };
        },
      );

      queryClient.setQueriesData({ queryKey: ["cart"] }, (oldCart: any) => {
        if (!oldCart || !Array.isArray(oldCart.items)) return oldCart;

        let changed = false;
        const nextItems = oldCart.items.map((ci: any) => {
          const delta = deltaMap.get(ci.product_id);
          if (delta === undefined) return ci;

          changed = true;
          const nextStock = Math.max(0, Number(ci.stock ?? 0) + delta);
          return { ...ci, stock: nextStock };
        });

        return changed ? { ...oldCart, items: nextItems } : oldCart;
      });
    });

    es.addEventListener("product.updated", (e) => {
      const parsed = safeParse(e);
      const { action, product_id, product } = parsed?.payload ?? {};

      if (action === "deleted" && product_id) {
        mutateProductCaches((list) => list.filter((p) => p.id !== product_id));
        queryClient.removeQueries({
          predicate: (q) =>
            q.queryKey[0] === "product-slug" &&
            (q.state.data as any)?.id === product_id,
        });
        return;
      }

      if (action === "updated" && product?.id) {
        mutateProductCaches((list) =>
          list.map((p) => (p.id === product.id ? { ...p, ...product } : p)),
        );
        if (product.slug) {
          queryClient.setQueryData(["product-slug", product.slug], product);
        }
        return;
      }

      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["admin-products"] });
    });

    es.addEventListener("category.updated", (e) => {
      const parsed = safeParse(e);
      const { action, category_id, category } = parsed?.payload ?? {};

      if (action === "deleted" && category_id) {
        queryClient.setQueryData(["categories"], (old: any[] = []) =>
          old.filter((c) => c.id !== category_id),
        );
        return;
      }
      if (action === "updated" && category?.id) {
        queryClient.setQueryData(["categories"], (old: any[] = []) =>
          old.map((c) => (c.id === category.id ? { ...c, ...category } : c)),
        );
        return;
      }

      queryClient.invalidateQueries({ queryKey: ["categories"] });
    });

    es.addEventListener("order.created", (e) => {
      const parsed = safeParse(e);
      const { order } = parsed?.payload ?? {};

      if (order?.id) {
        queryClient.setQueryData(["orders"], (old: any[] = []) =>
          old.some((o) => o.id === order.id) ? old : [order, ...old],
        );
      } else {
        queryClient.invalidateQueries({ queryKey: ["orders"] });
      }
    });

    es.addEventListener("order.updated", (e) => {
      const parsed = safeParse(e);
      const { order_id, status } = parsed?.payload ?? {};

      if (order_id && status) {
        const normalized = String(status).toLowerCase();
        patchOrderInLists(order_id, {
          status: normalized,
          ...(normalized === "cancelled"
            ? { cancelled_at: new Date().toISOString() }
            : {}),
        });
      }
    });

    es.addEventListener("payment.verified", (e) => {
      const parsed = safeParse(e);
      const orderId =
        parsed?.payload?.order_id ?? parsed?.payload?.data?.order_id;

      if (orderId) {
        patchOrderInLists(orderId, {
          payment_status: "paid",
          status: "confirmed",
        });
      } else {
        queryClient.invalidateQueries({ queryKey: ["orders"] });
        queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      }
    });

    es.addEventListener("admin.order_created", () => {
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
    });

    es.addEventListener("admin.user_updated", (e) => {
      const parsed = safeParse(e);
      const { action, user_id, is_blocked, role } = parsed?.payload ?? {};

      if (user_id) {
        queryClient.setQueriesData(
          { queryKey: ["admin-users"] },
          (oldData: any) => {
            if (!oldData) return oldData;
            const patchUser = (u: any) => {
              if (u.id !== user_id) return u;
              if (action === "block_updated") return { ...u, is_blocked };
              if (action === "role_updated") return { ...u, role };
              return u;
            };
            if (Array.isArray(oldData)) return oldData.map(patchUser);
            if (Array.isArray(oldData.users)) {
              return { ...oldData, users: oldData.users.map(patchUser) };
            }
            return oldData;
          },
        );
      } else {
        queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      }
    });

    es.addEventListener("role.updated", (e) => {
      const parsed = safeParse(e);
      const newRole = parsed?.payload?.role;
      if (!newRole) return;

      const patchUserRole = (old: any) => {
        if (!old) return old;
        if (old.role) return { ...old, role: newRole };
        if (old.user?.role) {
          return { ...old, user: { ...old.user, role: newRole } };
        }
        if (old.data?.role) {
          return { ...old, data: { ...old.data, role: newRole } };
        }
        if (old.data?.user?.role) {
          return {
            ...old,
            data: { ...old.data, user: { ...old.data.user, role: newRole } },
          };
        }
        return old;
      };

      for (const key of [["me"], ["profile"], ["auth", "me"], ["user"]]) {
        queryClient.setQueriesData({ queryKey: key }, patchUserRole);
      }

      void queryClient.refetchQueries({
        predicate: (q) => {
          const k = String(q.queryKey[0] ?? "");
          return k === "me" || k === "profile" || k === "auth" || k === "user";
        },
        type: "active",
      });
    });

    es.addEventListener("session.created", () => {
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    });

    es.addEventListener("session.revoked", (e) => {
      const parsed = safeParse(e);
      const { revoked_session_id, except_session_id } = parsed?.payload ?? {};
      if (revoked_session_id) {
        queryClient.setQueryData<any[]>(["sessions"], (old = []) =>
          old.filter((s) => s.id !== revoked_session_id),
        );
      } else {
        queryClient.invalidateQueries({ queryKey: ["sessions"] });
      }
    });

    es.addEventListener("account.blocked", () => {
      toast.error("Your account has been suspended by an administrator.");
      es.close();
      setIsConnected(false);
      onForceLogout?.();
      router.replace("/login?error=blocked");
    });

    es.addEventListener("account.locked", (e) => {
      const parsed = safeParse(e);
      const until = parsed?.payload?.until;
      toast.error(
        `Your account has been temporarily locked${until ? ` until ${new Date(until).toLocaleString()}` : ""}.`,
      );
      es.close();
      setIsConnected(false);
      onForceLogout?.();
      router.replace("/login?error=locked");
    });
    es.addEventListener("identity.updated", () => {
      queryClient.invalidateQueries({ queryKey: ["connected-identities"] });
    });
    es.addEventListener("mfa.updated", () => {
      queryClient.invalidateQueries({ queryKey: ["mfa-status"] });
    });

    es.onerror = () => {
      setIsConnected(false);
    };

    return () => {
      es.close();
      eventSourceRef.current = null;
      setIsConnected(false);
    };
  }, [enabled, queryClient, router, onForceLogout]);

  return { isConnected: enabled && isConnected };
}
