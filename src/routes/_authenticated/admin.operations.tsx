import { createFileRoute } from "@tanstack/react-router";
import { AdminBusinessReview } from "@/components/AdminBusinessReview";
import { MaterialReceipts } from "@/components/MaterialReceipts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, Panel } from "@/components/PageHeader";

export const Route = createFileRoute("/_authenticated/admin/operations")({
  head: () => ({ meta: [{ title: "ADMIN | Schedule HK" }] }),
  component: AdminOperations,
});

function AdminOperations() {
  return (
    <div className="space-y-4">
      <PageHeader title="ADMIN" />
      <Tabs defaultValue="review">
        <TabsList>
          <TabsTrigger value="review">운영 검토</TabsTrigger>
          <TabsTrigger value="materials">재료비</TabsTrigger>
        </TabsList>
        <TabsContent value="review"><Panel><AdminBusinessReview /></Panel></TabsContent>
        <TabsContent value="materials"><Panel><MaterialReceipts /></Panel></TabsContent>
      </Tabs>
    </div>
  );
}
