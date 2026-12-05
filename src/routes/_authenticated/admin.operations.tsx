import { createFileRoute } from "@tanstack/react-router";
import { AdminBusinessReview } from "@/components/AdminBusinessReview";
import { PageHeader, Panel } from "@/components/PageHeader";

export const Route = createFileRoute("/_authenticated/admin/operations")({
  head: () => ({ meta: [{ title: "ADMIN | Schedule HK" }] }),
  component: AdminOperations,
});

function AdminOperations() {
  return (
    <div className="space-y-4">
      <PageHeader title="ADMIN" />
      <Panel><AdminBusinessReview /></Panel>
    </div>
  );
}
