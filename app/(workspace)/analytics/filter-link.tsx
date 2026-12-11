"use client";

import Link, { useLinkStatus } from "next/link";

// A filter pill. The new numbers take a moment (open cases are read live), so the pill shows itself chosen
// the moment it is clicked, and analytics.css dims the dashboard until the new view arrives.
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="an-pending" aria-hidden="true" /> : null;
}

export function FilterLink({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return <Link href={href} aria-current={current ? "true" : undefined} scroll={false}>{children}<Pending /></Link>;
}
