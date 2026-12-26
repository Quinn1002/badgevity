import { redirect } from "next/navigation";

/**
 * Q17: /connect was an orphan page, no in-site link pointed to it, no
 * footer, and its connection status duplicated the unconnected branch
 * of /settings. It now redirects there. Old bookmarks land on the real
 * settings page instead of a dead end.
 */
export default function ConnectPage() {
  redirect("/settings");
}
