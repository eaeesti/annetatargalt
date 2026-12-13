import { useEffect, useRef, useState } from "react";

/**
 * A form's send, asked for once: begin() says no while one is under way,
 * as a second click before the first has had its answer would make a
 * second donation. end() lets it be sent again after an error, but only
 * until saved() says the server has it: from then on it stays sent, except
 * that Back from the bank, to a page the browser kept as it was, can pay
 * anew for one saved as payable again (an unpaid one-off donation).
 */
export function useSendOnce() {
  const [sending, setSending] = useState(false);
  // The same, for a click before the page has drawn the first
  const underWay = useRef(false);
  // Saved by the server; and whether Back from the bank opens it again
  const saved = useRef<"no" | "for good" | "payable again">("no");
  const reopen = () => {
    underWay.current = false;
    setSending(false);
  };
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || saved.current === "for good") return;
      saved.current = "no";
      reopen();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
  return {
    sending,
    /** False, and nothing done, when one is under way already */
    begin: () => {
      if (underWay.current) return false;
      underWay.current = true;
      setSending(true);
      return true;
    },
    /** After an error: it can be sent again, unless the server saved it */
    end: () => {
      if (saved.current === "no") reopen();
    },
    saved: ({ payableAgain }: { payableAgain: boolean }) => {
      saved.current = payableAgain ? "payable again" : "for good";
    },
    /** Under way or sent, as of now rather than of the last render */
    isSending: () => underWay.current,
  };
}
