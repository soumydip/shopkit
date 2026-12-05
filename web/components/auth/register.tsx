"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { BadgeCheck } from "lucide-react";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useRegister, useSendOtp } from "@/hooks/useAuth";
import { VerifyEmailDialog } from "./verifyEmail";

const VERIFY_TTL = 10 * 60 * 1000;

const schema = z.object({
  name: z.string().min(2, "Minimum 2 character name required"),
  email: z.string().email("wrong email format"),
  phone: z
    .string()
    .regex(/^\d{10}$/, "Only 10 digit phone number allowed")
    .optional()
    .or(z.literal("")),
  password: z
    .string()
    .min(8, "Minimum 8 character password required")
    .regex(/[A-Z]/, "At least 1 uppercase letter required")
    .regex(/[a-z]/, "At least 1 lowercase letter required")
    .regex(/[0-9]/, "At least 1 number required")
    .regex(/[^A-Za-z0-9]/, "At least 1 special character required"),
});
type Values = z.infer<typeof schema>;

export function RegisterForm() {
  const router = useRouter();
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [otpOpen, setOtpOpen] = useState(false);
  const sendOtp = useSendOtp();
  const register = useRegister();

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", email: "", phone: "", password: "" },
  });

  const isVerified = verifiedEmail !== null;

  useEffect(() => {
    if (!verifiedEmail) return;
    const t = setTimeout(() => setVerifiedEmail(null), VERIFY_TTL);
    return () => clearTimeout(t);
  }, [verifiedEmail]);

  async function startVerify() {
    if (!(await form.trigger("email"))) return;
    sendOtp.mutate(
      { email: form.getValues("email") },
      { onSuccess: () => setOtpOpen(true) },
    );
  }

  function onSubmit(v: Values) {
    register.mutate(
      {
        name: v.name,
        email: v.email,
        password: v.password,
        ...(v.phone ? { phone: v.phone } : {}),
      },
      {
        onSuccess: () => router.replace("/"),
        onError: (e) => {
          if (e.status === 403) setVerifiedEmail(null);
        },
      },
    );
  }

  return (
    <>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <FieldGroup>
          <Controller
            name="name"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="name">Full Name</FieldLabel>
                <Input
                  {...field}
                  id="name"
                  autoComplete="name"
                  aria-invalid={fieldState.invalid}
                />
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
              </Field>
            )}
          />

          <Controller
            name="email"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <div className="flex gap-2">
                  <Input
                    {...field}
                    id="email"
                    type="email"
                    autoComplete="email"
                    disabled={isVerified}
                    aria-invalid={fieldState.invalid}
                  />
                  {isVerified ? (
                    <span className="flex items-center gap-1 whitespace-nowrap text-sm text-green-600">
                      <BadgeCheck className="h-4 w-4" /> Verified
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={startVerify}
                      disabled={sendOtp.isPending}
                    >
                      {sendOtp.isPending ? "Sending..." : "Verify"}
                    </Button>
                  )}
                </div>
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
                {sendOtp.error && (
                  <p className="text-sm text-destructive">
                    {sendOtp.error.message}
                  </p>
                )}
              </Field>
            )}
          />

          <Controller
            name="phone"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="phone">Phone (optional)</FieldLabel>
                <Input
                  {...field}
                  id="phone"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  aria-invalid={fieldState.invalid}
                />
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
              </Field>
            )}
          />

          <Controller
            name="password"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <Input
                  {...field}
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={fieldState.invalid}
                />
                {fieldState.invalid && (
                  <FieldError errors={[fieldState.error]} />
                )}
              </Field>
            )}
          />

          {register.error && (
            <p className="text-sm text-destructive">{register.error.message}</p>
          )}

          <Button
            type="submit"
            className="w-full"
            disabled={!isVerified || register.isPending}
          >
            {register.isPending ? "loading..." : "Register"}
          </Button>
        </FieldGroup>
      </form>

      <VerifyEmailDialog
        open={otpOpen}
        onOpenChange={setOtpOpen}
        email={form.getValues("email")}
        onVerified={() => {
          setVerifiedEmail(form.getValues("email"));
          setOtpOpen(false);
        }}
      />
    </>
  );
}
