"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "../../../../components/ui/button";
import {
  CONNECTION_FAILED,
  failureMessage,
} from "../../../../lib/failure-message";

/**
 * Marks a gift's call made: it leaves the list, and its number is deleted,
 * so it can't be called again from here.
 */
export function CalledButton({ giftId }: { giftId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function markCalled() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/gifts/${giftId}/called`, {
        method: "POST",
      });
      if (!res.ok) {
        setError(await failureMessage(res, "Couldn't mark it called."));
        return;
      }
      router.refresh();
    } catch {
      setError(CONNECTION_FAILED);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button onClick={markCalled} disabled={busy}>
        Called
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
