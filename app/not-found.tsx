import { StatusPage } from "@/app/ui/status-page";

// Any address the app doesn't know.
export default function NotFound() {
  return <StatusPage title="We couldn't find that page" body="The link may be out of date or mistyped." />;
}
