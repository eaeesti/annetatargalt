"use client";

import { useRouter } from "next/navigation";
import { Button } from "../../../../components/ui/button";
import { ConfirmButton } from "../../../../components/confirm-button";
import { failureMessage } from "../../../../lib/failure-message";

/**
 * Marks a gift's call made, once asked whether it was: it leaves the list,
 * and its number is deleted, so a slip of the finger can't be undone.
 */
export function CalledButton({ giftId }: { giftId: number }) {
  const router = useRouter();

  async function markCalled(): Promise<string | null> {
    const res = await fetch(`/api/gifts/${giftId}/called`, { method: "POST" });
    if (!res.ok) return failureMessage(res, "Couldn't mark it called.");
    router.refresh();
    return null;
  }

  return (
    <ConfirmButton
      title="Was this call made?"
      description="It leaves the list, and the number is deleted for good."
      confirmLabel="Called"
      action={markCalled}
      trigger={<Button />}
    >
      Called
    </ConfirmButton>
  );
}
