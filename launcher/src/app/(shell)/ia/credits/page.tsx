import { redirect } from "next/navigation";

export default function IaCreditsRedirect() {
  redirect("/settings/billing");
}
