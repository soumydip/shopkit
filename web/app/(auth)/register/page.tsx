// app/(auth)/register/page.tsx
import Link from "next/link";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { RegisterForm } from "@/components/auth/register";
import { Suspense } from "react";
import LoginWithGoogle from "@/components/auth/LoginWithGoogle";
export default function RegisterPage() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Create Account</CardTitle>
      </CardHeader>
      <CardContent>
        <RegisterForm />
      </CardContent>
      <CardFooter className="justify-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="ml-1 underline">
          Login
        </Link>
      </CardFooter>
      {/* Add a Google login button here */}
      <Suspense fallback={<div className="mt-4 text-center">Loading...</div>}>
        <LoginWithGoogle className="mt-2" />
      </Suspense>
    </Card>
  );
}
