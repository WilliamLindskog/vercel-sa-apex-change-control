"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

// Runs the live connection check again by re-rendering the page on the server. It only reads.
export function CheckAgain({ at }: { at: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const time = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return <>
    <span className="cn-time" suppressHydrationWarning>at {time}</span>
    <button type="button" className="cn-again" onClick={() => start(() => router.refresh())} disabled={pending} aria-busy={pending}>{pending ? "Checking…" : "Check again"}</button>
  </>;
}
