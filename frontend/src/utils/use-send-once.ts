import { useEffect, useRef, useState } from "react";

/**
 * A form's send, asked for once: begin() says no while one is under way,
 * as a second click before the first has had its answer would make a
 * second donation. end() lets it be sent again, as after an error; so does
 * Back from the bank, to a page the browser kept as it was.
 */
export function useSendOnce() {
  const [sending, setSending] = useState(false);
  // The same, for a click before the page has drawn the first
  const underWay = useRef(false);
  const end = () => {
    underWay.current = false;
    setSending(false);
  };
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      underWay.current = false;
      setSending(false);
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
    end,
    /** Under way, as of now rather than of the last render */
    isSending: () => underWay.current,
  };
}
