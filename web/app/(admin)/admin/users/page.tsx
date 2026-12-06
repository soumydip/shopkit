"use client";

import { useEffect, useState } from "react";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  ChevronLeft,
  ChevronRight,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UserRowActions } from "@/components/admin/users/user-row-actions";
import { useAdminUsers } from "@/hooks/admin/use-admin-users";
import type { AdminUser, UserFilters } from "@/lib/admin-users-api";

function useDebounced<T>(value: T, ms = 400) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const money = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);

const date = (s: string) =>
  new Date(s).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

function StatusBadge({ user }: { user: AdminUser }) {
  if (user.is_blocked) return <Badge variant="destructive">Blocked</Badge>;
  if (user.lock_until && new Date(user.lock_until) > new Date()) {
    return (
      <Badge
        variant="secondary"
        title={new Date(user.lock_until).toLocaleString()}
      >
        Locked · {date(user.lock_until)}
      </Badge>
    );
  }
  return <Badge variant="outline">Active</Badge>;
}

export default function AdminUsersPage() {
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search);
  const [f, setF] = useState<Omit<UserFilters, "q">>({
    sortBy: "name",
    order: "asc",
    role: "all",
    blocked: "all",
  });
  const filters: UserFilters = { ...f, q: debouncedSearch };

  // Keep pagination tied to the active filters; changed filters derive page one.
  const filterKey = JSON.stringify([
    debouncedSearch,
    f.sortBy,
    f.order,
    f.role,
    f.blocked,
  ]);
  const [pagination, setPagination] = useState<{
    filterKey: string;
    cursors: string[];
  }>({ filterKey, cursors: [] });
  const cursors = pagination.filterKey === filterKey ? pagination.cursors : [];
  const cursor = cursors[cursors.length - 1] ?? "";

  const { data, isLoading, isFetching, isError, error } = useAdminUsers(
    filters,
    cursor,
  );
  const users = data?.users ?? [];

  return (
    <div className="space-y-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Users</h1>
        <p className="text-sm text-muted-foreground">
          Manage users, their roles, and account status.
        </p>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search by name, email, or ID"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <Select
          value={f.sortBy}
          onValueChange={(v) =>
            setF({ ...f, sortBy: v as UserFilters["sortBy"] })
          }
        >
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name">Name</SelectItem>
            <SelectItem value="created_at">Date Added</SelectItem>
            <SelectItem value="id">ID</SelectItem>
          </SelectContent>
        </Select>

        <Button
          variant="outline"
          size="icon"
          aria-label="Sort order"
          onClick={() =>
            setF({ ...f, order: f.order === "asc" ? "desc" : "asc" })
          }
        >
          {f.order === "asc" ? (
            <ArrowDownAZ className="h-4 w-4" />
          ) : (
            <ArrowUpAZ className="h-4 w-4" />
          )}
        </Button>

        <Select
          value={f.role}
          onValueChange={(v) => setF({ ...f, role: v as UserFilters["role"] })}
        >
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Roles</SelectItem>
            <SelectItem value="customer">Customer</SelectItem>
            <SelectItem value="seller">Seller</SelectItem>
            <SelectItem value="admin">Admin</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={f.blocked}
          onValueChange={(v) =>
            setF({ ...f, blocked: v as UserFilters["blocked"] })
          }
        >
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses </SelectItem>
            <SelectItem value="false">Unblock</SelectItem>
            <SelectItem value="true">Blocked</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Orders</TableHead>
              <TableHead className="text-right">Total Spent</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={7}>
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))}

            {isError && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-destructive"
                >
                  {error?.message}
                </TableCell>
              </TableRow>
            )}

            {!isLoading && !isError && users.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-muted-foreground"
                >
                  No users found. Try adjusting your search or filters.
                </TableCell>
              </TableRow>
            )}

            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell>
                  <div className="font-medium">{u.name}</div>
                  <div className="text-xs text-muted-foreground">{u.email}</div>
                </TableCell>
                <TableCell className="capitalize">{u.role}</TableCell>
                <TableCell>
                  <StatusBadge user={u} />
                </TableCell>
                <TableCell className="text-right">{u.order_count}</TableCell>
                <TableCell className="text-right">
                  {money(u.total_spent)}
                </TableCell>
                <TableCell>{date(u.created_at)}</TableCell>
                <TableCell>
                  <UserRowActions user={u} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Page {cursors.length + 1} {isFetching && !isLoading && "..."}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={cursors.length === 0}
            onClick={() =>
              setPagination({ filterKey, cursors: cursors.slice(0, -1) })
            }
          >
            <ChevronLeft className="mr-1 h-4 w-4" /> previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!data?.has_more}
            onClick={() =>
              data?.next_cursor &&
              setPagination({
                filterKey,
                cursors: [...cursors, data.next_cursor],
              })
            }
          >
            Next <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
