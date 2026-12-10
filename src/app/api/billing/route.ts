import { billingOverview } from "@/server/billing";
import { guard } from "@/server/guard";

/** The signed-in person's plan, usage this month and payment history. */
export const GET = guard({}, ({ user }) => billingOverview(user.id));
