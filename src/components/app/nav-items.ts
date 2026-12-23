import { Bike, BookOpen, LayoutDashboard, ListChecks, Luggage, Package, type LucideIcon } from "lucide-react";

/** inMore: on phones, listed under More instead of in the bottom bar. */
export type NavItem = { href: string; label: string; icon: LucideIcon; inMore?: boolean };

/**
 * Main navigation (the sidebar shows every item). The phone bottom bar has
 * room for five legible labels, so it shows four items and More.
 */
export const NAV_ITEMS: NavItem[] = [
  { href: "/garage", label: "My Snowmobiles", icon: Bike },
  { href: "/garage/board", label: "Garage Board", icon: LayoutDashboard },
  { href: "/garage/library", label: "Tasks & packages", icon: ListChecks, inMore: true },
  { href: "/garage/parts", label: "Parts", icon: Package },
  { href: "/garage/fiche", label: "Parts Fiche", icon: BookOpen, inMore: true },
  { href: "/garage/checklists", label: "Trip Checklist", icon: Luggage },
];
