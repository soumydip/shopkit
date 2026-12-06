"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import type { ApiError } from "@/lib/api";
import * as usersApi from "@/lib/admin-users-api";
import type { AdminUser, Role, UserFilters } from "@/lib/admin-users-api";

const KEY = ["admin-users"] as const;

export function useAdminUsers(filters: UserFilters, cursor: string) {
  return useQuery<usersApi.UsersPage, ApiError>({
    queryKey: [...KEY, filters, cursor],
    queryFn: () => usersApi.fetchUsers(filters, cursor),
    placeholderData: keepPreviousData,
  });
}

type Snapshot = [readonly unknown[], usersApi.UsersPage | undefined][];

async function patchUser(
  qc: QueryClient,
  id: string,
  patch: Partial<AdminUser>,
): Promise<Snapshot> {
  await qc.cancelQueries({ queryKey: KEY });
  const snapshot = qc.getQueriesData<usersApi.UsersPage>({ queryKey: KEY });

  qc.setQueriesData<usersApi.UsersPage>({ queryKey: KEY }, (old) =>
    old
      ? {
          ...old,
          users: old.users.map((u) => (u.id === id ? { ...u, ...patch } : u)),
        }
      : old,
  );
  return snapshot;
}

function rollback(qc: QueryClient, snapshot?: Snapshot) {
  snapshot?.forEach(([key, data]) => qc.setQueryData(key, data));
}

export function useUserActions() {
  const qc = useQueryClient();
  const settle = () => qc.invalidateQueries({ queryKey: KEY });
  const fail = (e: ApiError, snap?: Snapshot) => {
    rollback(qc, snap);
    toast.error(e.message);
  };

  return {
    block: useMutation<
      unknown,
      ApiError,
      { id: string; blocked: boolean },
      Snapshot
    >({
      mutationFn: (v) => usersApi.blockUser(v.id, v.blocked),
      onMutate: (v) => patchUser(qc, v.id, { is_blocked: v.blocked }),
      onSuccess: (_d, v) =>
        toast.success(
          v.blocked ? "User block  successfully" : "User unblock successfully",
        ),
      onError: (e, _v, snap) => fail(e, snap),
      onSettled: settle,
    }),

    lock: useMutation<
      unknown,
      ApiError,
      { id: string; until: string },
      Snapshot
    >({
      mutationFn: (v) => usersApi.lockUser(v.id, v.until),
      onMutate: (v) => patchUser(qc, v.id, { lock_until: v.until }),
      onSuccess: () => toast.success("User lock successfully"),
      onError: (e, _v, snap) => fail(e, snap),
      onSettled: settle,
    }),

    unlock: useMutation<unknown, ApiError, string, Snapshot>({
      mutationFn: (id) => usersApi.unlockUser(id),
      onMutate: (id) => patchUser(qc, id, { lock_until: null }),
      onSuccess: () => toast.success("User unlock successfully"),
      onError: (e, _id, snap) => fail(e, snap),
      onSettled: settle,
    }),

    role: useMutation<unknown, ApiError, { id: string; role: Role }, Snapshot>({
      mutationFn: (v) => usersApi.updateRole(v.id, v.role),
      onMutate: (v) => patchUser(qc, v.id, { role: v.role }),
      onSuccess: () => toast.success("User role updated successfully"),
      onError: (e, _v, snap) => fail(e, snap),
      onSettled: settle,
    }),
  };
}
