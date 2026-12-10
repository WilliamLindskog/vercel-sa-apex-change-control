import { StatusPage } from "@/app/ui/status-page";

// A case or page inside the app that doesn't exist, for example an old or mistyped case number.
export default function WorkspaceNotFound() {
  return <StatusPage title="We couldn't find that" body="The case or page may have a different number, or the link is out of date. The board lists every open and finished case." />;
}
