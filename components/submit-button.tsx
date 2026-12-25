"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui";

/** Shows that a server action is running and blocks repeat presses. */
export function SubmitButton({ children, busy }: { children: ReactNode; busy: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="w-full">
      {pending ? busy : children}
    </Button>
  );
}
