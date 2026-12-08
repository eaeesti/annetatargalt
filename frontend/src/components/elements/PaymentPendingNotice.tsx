import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  forgetUnconfirmedPayment,
  paymentUnconfirmedAt,
} from "@/utils/payment-return";

/**
 * Whether this form's payment came back still on its way (PENDING): read
 * once, in the browser, and then forgotten, so the form says so only once.
 */
export function useUnconfirmedPayment(inBrowser: boolean) {
  const pathname = usePathname();
  const [here] = useState(() => inBrowser && paymentUnconfirmedAt(pathname));
  useEffect(() => {
    if (here) forgetUnconfirmedPayment();
  }, [here]);
  return here;
}

/** That the payment may yet go through, so not to pay twice. */
export default function PaymentPendingNotice({
  text,
}: {
  text: string | null;
}) {
  if (!text) return null;
  return (
    <p
      role="status"
      className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200"
    >
      {text}
    </p>
  );
}
