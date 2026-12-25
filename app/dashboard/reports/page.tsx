import { redirect } from "next/navigation";

/** Sales figures are on Home; the order download is on Orders. */
export default function ReportsPage() {
  redirect("/dashboard/orders");
}
