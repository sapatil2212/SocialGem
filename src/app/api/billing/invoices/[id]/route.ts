import { invoicePdf } from "@/server/billing";
import { guard } from "@/server/guard";

/** One invoice as a PDF. Someone else's invoice looks the same as one that does not exist. */
export const GET = guard({ limit: { name: "invoice-pdf", max: 60, seconds: 3600 } }, async ({ user, params, query }) => {
  const bytes = await invoicePdf(user.id, params.id);
  const download = query.get("download") === "1";
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="socialgem-invoice-${params.id.slice(0, 12)}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
