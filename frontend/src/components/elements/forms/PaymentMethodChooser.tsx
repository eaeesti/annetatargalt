interface OptionProps {
  id: string;
  label: string | null;
  paymentMethod: string;
  setPaymentMethod: (method: string) => void;
}

function Option({ id, label, paymentMethod, setPaymentMethod }: OptionProps) {
  return (
    <div className="flex cursor-pointer! items-center gap-2">
      <input
        id={id}
        name="payment-method"
        type="radio"
        className="h-4 w-4 cursor-pointer border-slate-400 text-primary-600 checked:border-transparent focus:ring-primary-600"
        onChange={() => setPaymentMethod(id)}
        checked={id === paymentMethod}
      />
      <label
        htmlFor={id}
        className="block cursor-pointer text-sm leading-6 font-medium text-slate-900"
      >
        {label}
      </label>
    </div>
  );
}

interface PaymentMethodChooserProps {
  paymentMethod: string;
  setPaymentMethod: (method: string) => void;
  label: string | null;
  paymentInitiationText: string | null;
  cardPaymentsText: string | null;
}

export default function PaymentMethodChooser({
  paymentMethod,
  setPaymentMethod,
  label,
  paymentInitiationText,
  cardPaymentsText,
}: PaymentMethodChooserProps) {
  return (
    <fieldset aria-labelledby="paymentMethodLabel">
      {/* On one line when it fits; otherwise the label goes above the
          options, rather than every text breaking in its own column. */}
      <div className="flex flex-row flex-wrap gap-x-4 gap-y-1">
        <legend
          id="paymentMethodLabel"
          className="text-sm leading-6 font-medium text-slate-900"
        >
          {label}:
        </legend>
        <div className="flex flex-row flex-wrap gap-x-4 gap-y-1">
          <Option
            id="paymentInitiation"
            label={paymentInitiationText}
            paymentMethod={paymentMethod}
            setPaymentMethod={setPaymentMethod}
          />
          <Option
            id="cardPayments"
            label={cardPaymentsText}
            paymentMethod={paymentMethod}
            setPaymentMethod={setPaymentMethod}
          />
        </div>
      </div>
    </fieldset>
  );
}
