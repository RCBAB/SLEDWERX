import { cn } from "@/components/ui/cn";
import { PRIORITY_LABEL, type IssuePriority } from "@/lib/issues/types";

export const PRIORITY_STYLE: Record<IssuePriority, string> = {
  critical: "bg-red-500/20 text-red-200 ring-red-500/60",
  high: "bg-orange-500/15 text-orange-200 ring-orange-500/50",
  medium: "bg-amber-400/10 text-amber-200 ring-amber-400/40",
  low: "bg-white/5 text-muted ring-white/15",
};

export function PriorityBadge({ priority, className }: { priority: IssuePriority; className?: string }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ring-1", PRIORITY_STYLE[priority], className)}
      data-testid="issue-priority"
    >
      {PRIORITY_LABEL[priority]}
    </span>
  );
}
