import { signOut } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { PrimaryNav } from "@/components/layout/primary-nav";
import { APP_NAME } from "@/lib/brand";

export function AppShell({
  children,
  userName,
  organizationName,
}: {
  children: React.ReactNode;
  userName: string;
  organizationName: string;
  currentPath?: string;
}) {
  return (
    <div className="min-h-screen min-w-0 overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-white focus:px-4 focus:py-3 focus:text-lg"
      >
        Skip to main content
      </a>
      <header className="border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur">
        <div className="mx-auto flex w-full min-w-0 max-w-[92rem] flex-col gap-4 px-3 py-4 md:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="brand-mark text-3xl text-[var(--brand)] md:text-4xl">{APP_NAME}</p>
              <p className="text-base text-[var(--muted-foreground)]">
                {organizationName} · Signed in as {userName}
              </p>
            </div>
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/login" });
              }}
            >
              <Button type="submit" variant="outline" size="small">
                Sign out
              </Button>
            </form>
          </div>
          <PrimaryNav />
        </div>
      </header>
      <main id="main-content" className="mx-auto w-full min-w-0 max-w-[92rem] px-3 py-6 md:px-5 md:py-8">
        {children}
      </main>
    </div>
  );
}
