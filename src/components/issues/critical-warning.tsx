"use client";

import { AlertTriangle, ChevronRight, OctagonAlert } from "lucide-react";
import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from "react";

import { cn } from "@/components/ui/cn";
import { PriorityBadge } from "@/components/issues/priority-badge";
import { hasCriticalIssue, issueDetailLine, issueSummary, sortIssues, type Issue } from "@/lib/issues/types";

type Opener = (issueId: string) => void;

const IssueOpenerContext = createContext<RefObject<Opener | null> | null>(null);

/**
 * Lets the open-issues panel (ActiveIssues) open an issue's details in the
 * sled's issue list (SledIssues), wherever on the page each of them is
 * rendered. Wrap one sled's panel and issue list in it.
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
 * Every open issue, most urgent first (Critical, High, Medium, Low), each one
 * opening its details. Shown in the same place on the Garage Board and the
 * sled page. With an open Critical issue the panel is red and says the sled
 * isn't ready to ride (the readiness rule itself is unchanged: hasCriticalIssue).
 * Resolved and deleted issues aren't open, so they leave the panel.
 */
export function ActiveIssues({ issues, big = false, className }: { issues: Issue[]; big?: boolean; className?: string }) {
  const ref = useContext(IssueOpenerContext);
  const open = sortIssues(issues.filter((i) => i.status === "open"));
  if (!open.length) return null;
  const critical = open.filter((i) => i.priority === "critical");
  const notReady = hasCriticalIssue(open);

  return (
    <div
      data-testid="active-issues"
      data-critical={notReady ? "true" : "false"}
      className={cn(
        "rounded-lg border px-3 py-1",
        notReady ? "border-red-500/60 bg-red-500/15" : "border-white/10 bg-background/40",
        big ? "text-lg" : "text-sm",
        className,
      )}
    >
      {notReady ? (
        <p role="status" data-testid="ride-warning" className={cn("flex items-center gap-2 font-semibold text-red-200", big ? "min-h-14" : "min-h-11")}>
          <OctagonAlert aria-hidden className="size-5 shrink-0 text-red-400" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            Not ready to ride: {critical.length === 1 ? `critical issue “${critical[0].title}”` : `${critical.length} critical issues`}
          </span>
        </p>
      ) : (
        <p data-testid="issue-summary" className={cn("flex items-center gap-2 font-semibold text-foreground/90", big ? "min-h-14" : "min-h-11")}>
          <AlertTriangle aria-hidden className="size-5 shrink-0 text-amber-300" />
          <span>{issueSummary(open)}</span>
        </p>
      )}
      <ul className={cn("mb-1 space-y-1 border-t pt-1", notReady ? "border-red-500/30" : "border-white/10")} data-testid="active-issue-list">
        {open.map((issue) => (
          <li key={issue.id} data-testid="issue-row" data-priority={issue.priority} data-status={issue.status}>
            <button
              type="button"
              aria-label={`View issue ${issue.title}`}
              onClick={() => ref?.current?.(issue.id)}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-1 text-left font-semibold hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-accent",
                big ? "min-h-14" : "min-h-11",
              )}
            >
              <PriorityBadge priority={issue.priority} className={cn("w-20 justify-center", big && "w-24 text-sm")} />
              <span className="min-w-0 flex-1 py-1">
                <span className="block text-foreground [overflow-wrap:anywhere]" data-testid="issue-title">
                  {issue.title}
                </span>
                <span className="block card-detail font-normal text-muted">{issueDetailLine(issue)}</span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
