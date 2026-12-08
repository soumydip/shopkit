import { RequireAuth } from "@/components/auth/guards";
export default function CustomerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <main className="container mx-auto flex-1 px-4 py-8">{children}</main>
      </div>
    </RequireAuth>
  );
}
