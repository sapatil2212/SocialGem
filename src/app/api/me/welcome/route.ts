import { guard } from "@/server/guard";
import { dismissWelcome, welcomeState } from "@/server/onboarding";

/** Whether to show the welcome pop-up. It shows once, until it is closed. */
export const GET = guard({}, ({ user }) => welcomeState(user.id));
export const POST = guard({ limit: { name: "me-welcome", max: 20, seconds: 3600 } }, ({ user }) => dismissWelcome(user.id));
