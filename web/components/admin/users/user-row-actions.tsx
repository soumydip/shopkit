"use client";

import { useState } from "react";
import {
  Ban,
  CheckCircle2,
  Clock,
  LockOpen,
  MoreHorizontal,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useUserActions } from "@/hooks/admin/use-admin-users";
import type { AdminUser, Role } from "@/lib/admin-users-api";

type DialogKind = "block" | "lock" | "role" | null;

const HOUR = 3_600_000;
const PRESETS = [
  { label: "1 hour", ms: HOUR },
  { label: "24 hours", ms: 24 * HOUR },
  { label: "7 days", ms: 7 * 24 * HOUR },
];

const ROLE_ITEMS = [
  { value: "customer", label: "Customer" },
  { value: "seller", label: "Seller" },
  { value: "admin", label: "Admin" },
];

const getLockUntil = (ms: number) => new Date(Date.now() + ms).toISOString();

export function UserRowActions({ user }: { user: AdminUser }) {
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [role, setRole] = useState<Role>(user.role);
  const [custom, setCustom] = useState("");
  const actions = useUserActions();

  const isLocked = !!user.lock_until && new Date(user.lock_until) > new Date();
  const close = () => setDialog(null);

  const lockFor = (ms: number) =>
    actions.lock.mutate(
      { id: user.id, until: getLockUntil(ms) },
      { onSuccess: close },
    );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" aria-label="Actions" />}
        >
          <MoreHorizontal className="h-4 w-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Actions</DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setDialog("block")}>
            {user.is_blocked ? (
              <CheckCircle2 className="mr-2 h-4 w-4" />
            ) : (
              <Ban className="mr-2 h-4 w-4" />
            )}
            {user.is_blocked ? "Unblock" : "Block"}
          </DropdownMenuItem>
          {isLocked ? (
            <DropdownMenuItem onClick={() => actions.unlock.mutate(user.id)}>
              <LockOpen className="mr-2 h-4 w-4" /> Unlock
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => setDialog("lock")}>
              <Clock className="mr-2 h-4 w-4" /> Lock
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => {
              setRole(user.role);
              setDialog("role");
            }}
          >
            <ShieldCheck className="mr-2 h-4 w-4" /> Change Role
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Block / Unblock */}
      <AlertDialog
        open={dialog === "block"}
        onOpenChange={(o) => !o && close()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {user.is_blocked ? "Unblock ?" : "Block ?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {user.is_blocked
                ? `${user.name} can now login and access the system.`
                : `${user.name}- can not login or access the system until unblocked.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={actions.block.isPending}
              onClick={() =>
                actions.block.mutate(
                  { id: user.id, blocked: !user.is_blocked },
                  { onSuccess: close },
                )
              }
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Lock */}
      <Dialog open={dialog === "lock"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lock User</DialogTitle>
            <DialogDescription>Lock the user {user.name}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <Button
                key={p.label}
                variant="outline"
                disabled={actions.lock.isPending}
                onClick={() => lockFor(p.ms)}
              >
                {p.label}
              </Button>
            ))}
          </div>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Custom lock-until date & time (UTC)
            </p>
            <Input
              type="datetime-local"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={close}>
              Cencel
            </Button>
            <Button
              disabled={
                !custom ||
                new Date(custom) <= new Date() ||
                actions.lock.isPending
              }
              onClick={() =>
                actions.lock.mutate(
                  { id: user.id, until: new Date(custom).toISOString() },
                  { onSuccess: close },
                )
              }
            >
              Lock user
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Role */}
      <Dialog open={dialog === "role"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change User Role</DialogTitle>
            <DialogDescription>set new role for {user.name}</DialogDescription>
          </DialogHeader>
          <Select
            items={ROLE_ITEMS}
            value={role}
            onValueChange={(v) => v && setRole(v as Role)}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLE_ITEMS.map((i) => (
                <SelectItem key={i.value} value={i.value}>
                  {i.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="ghost" onClick={close}>
              cencel
            </Button>
            <Button
              disabled={role === user.role || actions.role.isPending}
              onClick={() =>
                actions.role.mutate({ id: user.id, role }, { onSuccess: close })
              }
            >
              save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
