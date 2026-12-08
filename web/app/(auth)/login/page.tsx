import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoginForm } from "@/components/auth/login";
import { Metadata } from "next";
import { Skeleton } from "@/components/ui/skeleton";
import LoginWithGoogle from "@/components/auth/LoginWithGoogle";

export const metadata: Metadata = {
  title: "Login | shopkit",
  description: "Login to your account",
  keywords: ["login", "account", "shopkit"],
};

export default function LoginPage() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Login</CardTitle>
      </CardHeader>
      <CardContent>
        <Suspense fallback={<Skeleton className="h-9 w-full" />}>
          <LoginForm />
          <LoginWithGoogle className="mt-2" />
        </Suspense>
      </CardContent>
    </Card>
  );
}
