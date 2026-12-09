import { Bike, BookOpen, LayoutDashboard, ListChecks, Package, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

/** Main navigation. More sections are added as each phase ships. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/garage", label: "My Snowmobiles", icon: Bike },
  { href: "/garage/board", label: "Garage Board", icon: LayoutDashboard },
  { href: "/garage/library", label: "Tasks & packages", icon: ListChecks },
  { href: "/garage/parts", label: "Parts", icon: Package },
  { href: "/garage/fiche", label: "Parts Fiche", icon: BookOpen },
];
