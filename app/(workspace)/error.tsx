"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";
import { StatusPage } from "@/app/ui/status-page";

// Shown inside the app's frame when a page fails to load, for example when Apex's systems don't answer.
// Nothing was changed: pages only read. "Try again" reloads the page's data from the server.
export default function WorkspaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  useEffect(() => { console.error(error); }, [error]);
  return <StatusPage title="This page didn't load" body="Something went wrong while reading the data for this page. Nothing was changed. Try again, or go back to the board." reference={error.digest}>
    <button type="button" className="btn btn-primary" onClick={() => startTransition(() => { router.refresh(); reset(); })}>Try again</button>
  </StatusPage>;
}
