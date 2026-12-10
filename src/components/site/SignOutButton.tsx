"use client";

import { signOut } from "next-auth/react";

export default function SignOutButton() {
  return (
    <button type="button" onClick={() => signOut({ callbackUrl: "/login" })} className="cursor-pointer font-medium text-brand-ink hover:underline">
      Sign out
    </button>
  );
}
