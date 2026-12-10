import { z } from "zod";
import { passwordSchema } from "@/lib/auth-schemas";
import { guard } from "@/server/guard";
import { changePassword } from "@/server/profile";

const body = z
  .object({ current: z.string().min(1, "Enter your current password.").max(128), password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: "The new passwords do not match.", path: ["confirm"] });

// Counts with log in attempts' spirit: few tries, so the current password cannot be guessed here.
export const POST = guard({ body, limit: { name: "me-password", max: 8, seconds: 900 } }, ({ user, body }) => changePassword(user.id, body.current, body.password));
