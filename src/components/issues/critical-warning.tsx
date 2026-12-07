"use client";

import { ChevronRight, OctagonAlert } from "lucide-react";
import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from "react";

import { cn } from "@/components/ui/cn";
import { hasCriticalIssue, type Issue } from "@/lib/issues/types";

type Opener = (issueId: string) => void;

const IssueOpenerContext = createContext<RefObject<Opener | null> | null>(null);

/**
 * Lets a critical-issue warning open an issue's details in the sled's issue
 * list (SledIssues), wherever on the page each of them is rendered. Wrap one
 * sled's warning and issue list in it.
 */
export function IssueOpenerProvider({ children }: { children: ReactNode }) {
  const ref = useRef<Opener | null>(null);
  return <IssueOpenerContext.Provider value={ref}>{children}</IssueOpenerContext.Provider>;
}

/** Used by SledIssues to receive "open this issue" requests. `open` must be stable. */
export function useRegisterIssueOpener(open: Opener) {
  const ref = useContext(IssueOpenerContext);
  useEffect(() => {
    if (!ref) return;
    ref.current = open;
    return () => {
      if (ref.current === open) ref.current = null;
    };
  }, [ref, open]);
}

/**
 * An unresolved Critical issue: the sled isn't ready to ride. Shown in red on
 * the Garage Board and the sled page, separate from the maintenance status
 * (which is unchanged). Each critical issue opens its details.
 */
export function CriticalIssueWarning({ issues, big = false, className }: { issues: Issue[]; big?: boolean; className?: string }) {
  const ref = useContext(IssueOpenerContext);
  if (!hasCriticalIssue(issues)) return null;
  const critical = issues.filter((i) => i.status === "open" && i.priority === "critical");
  const open = (id: string) => ref?.current?.(id);
  const button = cn(
    "flex w-full items-center gap-2 rounded-md text-left hover:bg-red-500/15 focus-visible:outline-2 focus-visible:outline-red-300",
    big ? "min-h-14" : "min-h-11",
  );

  return (
    <div
      role="status"
      data-testid="ride-warning"
      className={cn(
        "rounded-lg border border-red-500/60 bg-red-500/15 px-3 py-1 font-semibold text-red-200",
        big ? "text-lg" : "text-sm",
        className,
      )}
    >
      {critical.length === 1 ? (
        <button type="button" className={button} data-testid="ride-warning-issue" onClick={() => open(critical[0].id)}>
          <OctagonAlert aria-hidden className="size-5 shrink-0 text-red-400" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">Not ready to ride: critical issue “{critical[0].title}”</span>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-red-300" />
        </button>
      ) : (
        <>
          <p className={cn("flex items-center gap-2", big ? "min-h-14" : "min-h-11")}>
            <OctagonAlert aria-hidden className="size-5 shrink-0 text-red-400" />
            <span>Not ready to ride: {critical.length} critical issues</span>
          </p>
          <ul className="mb-1 space-y-1 border-t border-red-500/30 pt-1">
            {critical.map((issue) => (
              <li key={issue.id}>
                <button type="button" className={cn(button, "pl-7")} data-testid="ride-warning-issue" onClick={() => open(issue.id)}>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">“{issue.title}”</span>
                  <ChevronRight aria-hidden className="size-5 shrink-0 text-red-300" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
