import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";

import { AccountMenu } from "@/components/app/account-menu";
import { FreeDrawLink } from "@/components/draw/free-draw-link";
import { BottomNav, SideNav } from "@/components/app/nav";
import { GarageModeToggle } from "@/components/keyboard/garage-mode";
import { Logo } from "@/components/ui/logo";

/** Private, signed-in pages: never indexed. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function GarageLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1">
      <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 xl:w-64 flex-col border-r border-white/10 bg-surface/60 px-4 py-6 lg:flex">
        <Logo href="/garage" className="h-8 self-start px-3 xl:h-10" />
        <div className="mt-8">
          <SideNav />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-2 border-b border-white/10 bg-background/90 px-4 backdrop-blur sm:px-6 xl:px-10">
          <Logo href="/garage" className="h-8 lg:invisible" />
          <div className="flex items-center gap-2">
            <FreeDrawLink />
            <GarageModeToggle />
            <Suspense fallback={<div className="h-9 w-24 animate-pulse rounded-lg bg-white/5" />}>
              <AccountMenu />
            </Suspense>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-6 lg:pb-10 xl:px-10">{children}</main>
      </div>

      <BottomNav />
    </div>
  );
}
