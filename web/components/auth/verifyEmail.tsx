"use client";
import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Button } from "@/components/ui/button";
import { useSendOtp, useVerifyOtp } from "@/hooks/useAuth";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  email: string;
  onVerified: () => void;
}

export function VerifyEmailDialog({
  open,
  onOpenChange,
  email,
  onVerified,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <VerifyEmailForm email={email} onVerified={onVerified} />}
    </Dialog>
  );
}

function VerifyEmailForm({
  email,
  onVerified,
}: Pick<Props, "email" | "onVerified">) {
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(30);
  const verify = useVerifyOtp();
  const resend = useSendOtp();

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const submit = (code: string) =>
    verify.mutate({ email, otp: code }, { onSuccess: onVerified });

  return (
    <DialogContent className="sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>Email verify</DialogTitle>
        <DialogDescription>
          A otp will be sent to your email{email} . Please enter the otp to
          verify your email.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col items-center gap-3">
        <InputOTP
          maxLength={6}
          value={otp}
          onChange={setOtp}
          onComplete={submit}
          disabled={verify.isPending}
        >
          <InputOTPGroup>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <InputOTPSlot key={i} index={i} />
            ))}
          </InputOTPGroup>
        </InputOTP>

        {verify.error && (
          <p className="text-sm text-destructive">{verify.error.message}</p>
        )}

        <Button
          variant="ghost"
          size="sm"
          disabled={cooldown > 0 || resend.isPending}
          onClick={() =>
            resend.mutate(
              { email },
              {
                onSuccess: () => {
                  setCooldown(30);
                  setOtp("");
                },
              },
            )
          }
        >
          {cooldown > 0 ? `${cooldown} sec` : "Resend OTP"}
        </Button>
      </div>
    </DialogContent>
  );
}
