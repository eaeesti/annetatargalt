"use client";

import { Suspense, useEffect, useId, useRef, useState } from "react";
import { at, isRecord } from "@/utils/object";
import AmountChooser from "../elements/forms/AmountChooser";
import DonationTypeChooser from "../elements/forms/DonationTypeChooser";
import Button from "../elements/Button";
import NameInput from "../elements/forms/NameInput";
import EmailInput from "../elements/forms/EmailInput";
import IdCodeInput from "../elements/forms/IdCodeInput";
import {
  formatAmount,
  formatAmountWithCents,
  withCurrency,
} from "@/utils/money";
import CheckboxInput from "../elements/forms/CheckboxInput";
import { makeDonationRequest } from "@/utils/donation";
import { describeErrorResponse, readStrapiJson } from "@/utils/strapi";
import { useRouter, useSearchParams } from "next/navigation";
import BankChooser from "../elements/forms/BankChooser";
import Markdown from "../elements/Markdown";
import TintedImage from "../elements/TintedImage";
import { format, withoutNote } from "@/utils/string";
import {
  type Needed,
  typed,
  unfinished,
  useWhenLeft,
} from "@/utils/unfinished";
import { classes } from "@/utils/react";
import { useInBrowser } from "@/utils/use-in-browser";
import {
  ArrowLeftIcon,
  GiftIcon,
  PencilIcon,
} from "@heroicons/react/24/outline";
import CauseChooser, {
  activeCauses,
  causeChooserTexts,
} from "../elements/forms/CauseChooser";
import Proportions from "@/utils/proportions";
import Modal from "../Modal";
import type { ModalData } from "../Modal";
import CompanyInput from "../elements/forms/CompanyInput";
import { track, trackBeforeLeaving } from "@/utils/analytics";
import DedicationInput from "../elements/forms/DedicationInput";
import DonationLines from "../elements/forms/DonationLines";
import DonationOverview from "../elements/forms/DonationOverview";
import SummaryBar from "../elements/forms/SummaryBar";
import PaymentMethodChooser from "../elements/forms/PaymentMethodChooser";
import type {
  StrapiDonationSection,
  StrapiGlobal,
  StrapiPage,
} from "@/types/generated/strapi";
import { localeOf } from "@/utils/locale";
import {
  clearDonationDraft,
  donationDraftJson,
  keptCauseKeys,
  loadDonationDraft,
  parseDonationDraft,
  saveDonationDraft,
} from "@/utils/donation-draft";
import type { DonationState } from "@/utils/donation-draft";
import { rememberPaymentPage } from "@/utils/payment-return";
import {
  splitChoices,
  splitFacts,
  supportShare,
} from "@/utils/donation-amounts";
import PaymentPendingNotice, {
  useUnconfirmedPayment,
} from "@/components/elements/PaymentPendingNotice";

interface DonationSectionProps extends StrapiDonationSection {
  global: StrapiGlobal;
  page: StrapiPage;
  /** Where its link to the gift form goes, if it has one (giftLinkText) */
  giftFormPath?: string | null;
}

/**
 * The donation form. A link can choose one-off giving (?type=onetime) and an
 * organization to give to (?org=). Pages are served from a cache, so the
 * server that renders them never sees a visitor's query string: the cached
 * page has the form with its defaults, which is the fallback here, and the
 * browser replaces it with a form that has the link's choices. On a
 * navigation within the site the query is already known, so the form starts
 * out with them.
 *
 * The browser's form is also the one that keeps a draft (see
 * utils/donation-draft) and picks it up again.
 *
 * A section with gift texts is the gift form instead (GiftFormSection).
 */
export default function DonationSection(props: DonationSectionProps) {
  return (
    <Suspense
      fallback={
        <DonationForm
          {...props}
          linkType={null}
          linkOrg={null}
          keepsDraft={false}
        />
      }
    >
      <DonationFormForLink {...props} />
    </Suspense>
  );
}

/** Whether a history entry is the details step's, from its state. */
const isDetailsEntry = (state: unknown) =>
  isRecord(state) && state.donationStage === 1;

function DonationFormForLink(props: DonationSectionProps) {
  const searchParams = useSearchParams();
  const linkType = searchParams.get("type");
  const linkOrg = searchParams.get("org");
  // False while React hydrates this form from HTML the server rendered, which
  // can't have the draft kept in the visitor's browser. The form is then made
  // anew, with the draft. (The cached pages have the fallback instead, so
  // there this is true from the start.)
  const inBrowser = useInBrowser();

  // a link with other choices starts the form afresh
  return (
    <DonationForm
      key={`${linkType}/${linkOrg}/${inBrowser}`}
      {...props}
      linkType={linkType}
      linkOrg={linkOrg}
      keepsDraft={inBrowser}
    />
  );
}

interface DonationFormProps extends DonationSectionProps {
  linkType: string | null;
  linkOrg: string | null;
  keepsDraft: boolean;
}

function DonationForm({
  linkType,
  linkOrg,
  keepsDraft,
  ...props
}: DonationFormProps) {
  const router = useRouter();

  const [modalOpen, setModalOpen] = useState(false);
  const [modalData, setModalData] = useState<ModalData>({});

  function showModal(data: ModalData) {
    setModalData(data);
    setModalOpen(true);
  }

  const locale = localeOf(props.global);
  const amounts = [props.amount1, props.amount2, props.amount3];
  const amountOptions = amounts
    .filter((a): a is number => a !== null)
    .map((amount) => ({
      value: amount,
      label: withCurrency(amount, props.global.currency, locale),
    }));
  // An inactive organization takes no donations, so the form leaves it out.
  const causes = activeCauses(props);

  // Support for the platform is chosen like a cause, its share going to the
  // platform's own organization: what's split is the causes and it.
  const supportOrganization = props.global.tipOrganizationInternalId;
  const choices = splitChoices(causes, supportOrganization);

  const link = `${linkType}/${linkOrg}`;
  const fromLink = linkType !== null || linkOrg !== null;
  // A link that names one of the organizations starts with its cause chosen,
  // all of it going there. Otherwise nothing is chosen to begin with.
  const linksOrganization =
    !!linkOrg &&
    causes.data.some((cause) =>
      cause.organizations.some(
        (organization) => organization.internalId === linkOrg,
      ),
    );

  const { toKept, fromKept } = keptCauseKeys(causes.data);

  // The form as the visitor left it in this tab, or as the link chooses it.
  const [initial] = useState(() => {
    const donation: DonationState = {
      amount: amountOptions[1]?.value ?? amountOptions[0]?.value ?? 0,
      type: linkType === "onetime" ? "onetime" : "recurring",
      firstName: "",
      lastName: "",
      email: "",
      idCode: "",
      bank: "",
      companyDonation: false,
      companyName: "",
      companyCode: "",
      dedicateDonation: false,
      dedicationName: "",
      dedicationEmail: "",
      dedicationMessage: "",
      proportions: linksOrganization
        ? Proportions.fromStrapiData(choices.data, linkOrg ?? undefined)
        : Proportions.fromStrapiDataNoneChosen(choices.data),
      paymentMethod: "paymentInitiation",
      // Asked, not assumed
      newsletter: false,
      acceptTerms: false,
    };
    const draft = keepsDraft
      ? parseDonationDraft(loadDonationDraft(), link, {
          proportions: toKept(donation.proportions),
          banks: props.banks.map(({ bank }) => bank),
        })
      : null;
    return draft
      ? {
          ...draft,
          donation: {
            ...draft.donation,
            proportions: fromKept(draft.donation.proportions),
          },
        }
      : { stage: 0, donation };
  });
  const [donation, setDonation] = useState(initial.donation);
  // Back from the bank with a payment that may yet go through
  const unconfirmed = useUnconfirmedPayment(keepsDraft);

  const [validity, setValidity] = useState<Record<string, boolean>>({});
  const stageValidity: Record<number, boolean> = {
    // a cause or support chosen
    0:
      at(validity, ["amount"]).every(Boolean) &&
      donation.proportions.chosenKeys().length > 0,
    // The dedication only counts for a one-off donation, the only kind that
    // shows it: one left half-filled before switching to monthly doesn't block.
    1: at(validity, [
      "firstName",
      "lastName",
      "email",
      "idCode",
      "company",
      ...(donation.type === "onetime" ? ["dedication"] : []),
    ]).every(Boolean),
    2:
      donation.acceptTerms &&
      (donation.type === "recurring" ? !!donation.bank : true),
  };
  // Donate is on the details step, so it waits for all of it.
  const canDonate = stageValidity[0] && stageValidity[1] && stageValidity[2];
  // And what it still waits for, said under it, in the order the form asks:
  // the fields by their labels (the ID code's without its "(optional)"), the
  // bank and the terms in words of their own.
  const company = donation.companyDonation;
  const dedication = donation.type === "onetime" && donation.dedicateDonation;
  const needed: Needed[] = [
    typed(
      "first_name",
      !validity.firstName,
      donation.firstName,
      props.firstNameText,
    ),
    typed(
      "last_name",
      !validity.lastName,
      donation.lastName,
      props.lastNameText,
    ),
    typed("email", !validity.email, donation.email, props.emailText),
    typed(
      "id_code",
      !validity.idCode,
      donation.idCode,
      withoutNote(props.idCodeText),
    ),
    typed(
      "company_name",
      company && !validity.companyName,
      donation.companyName,
      props.companyNameText,
    ),
    typed(
      "company_code",
      company && !validity.companyCode,
      donation.companyCode,
      props.companyCodeText,
    ),
    typed(
      "dedication_name",
      dedication && !validity.dedicationName,
      donation.dedicationName,
      props.dedicationNameText,
    ),
    typed(
      "dedication_email",
      dedication && !validity.dedicationEmail,
      donation.dedicationEmail,
      props.dedicationEmailText,
    ),
    {
      field: "bank",
      blocking: donation.type === "recurring" && !donation.bank,
      empty: true,
      label: props.bankNeededText,
    },
    {
      field: "terms",
      blocking: !donation.acceptTerms,
      empty: true,
      label: props.termsNeededText,
    },
  ];
  const stillNeeded = needed.flatMap(({ blocking, label }) =>
    blocking && label ? [label] : [],
  );
  // Two steps: the amount and where it goes, then details and paying. (A
  // draft from when there were more steps picks up on the last.)
  const lastStage = 1;
  const [stage, setStage] = useState(Math.min(initial.stage, lastStage));
  const [donated, setDonated] = useState(false);

  // Kept as the visitor goes, but only once they change something: just
  // opening another link's form leaves the draft of the one they filled in.
  const keptDraft = useRef<string | null>(null);
  const draftJson = donationDraftJson(link, stage, {
    ...donation,
    proportions: toKept(donation.proportions),
  });
  useEffect(() => {
    if (!keepsDraft) return;
    if (keptDraft.current !== null && draftJson !== keptDraft.current) {
      saveDonationDraft(draftJson);
    }
    keptDraft.current = draftJson;
  }, [keepsDraft, draftJson]);

  // Started: the visitor's first change, or Next (a link can choose it all),
  // once each time the form opens.
  const started = useRef(false);
  const [hasStarted, setHasStarted] = useState(false);
  const start = () => {
    if (started.current) return;
    started.current = true;
    setHasStarted(true);
    track("donation-form:started", { from_link: fromLink });
  };
  // Donate is asked for once: a second click, before the first has had its
  // answer, finds it under way.
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const stopSending = () => {
    sendingRef.current = false;
    setSending(false);
  };
  // Back from the bank, a page the browser kept as it was can be sent again
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) stopSending();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
  useWhenLeft(hasStarted && !sending && !donated, () => {
    // The first step's Next says nothing under it: these are for this alone.
    const neededFirst: Needed[] = [
      {
        field: "amount",
        blocking: !validity.amount,
        empty: !donation.amount,
        label: null,
      },
      {
        field: "cause",
        blocking: donation.proportions.chosenKeys().length === 0,
        empty: true,
        label: null,
      },
    ];
    track("donation-form:left", {
      step: stage === 0 ? "donation" : "info",
      ...unfinished(stage === 0 ? neededFirst : needed),
    });
  });
  const openedAs = useRef<string | null>(null);
  useEffect(() => {
    openedAs.current ??= draftJson;
    if (draftJson !== openedAs.current) start();
  });

  // Each step has its own entry in the browser's history, so its back
  // button goes back a step instead of leaving the form, and forward again.
  // (Next.js keeps its own state in an entry pushed like this, so the page
  // stays as it is.) Forward to the details only with a cause still chosen.
  const canGoOn = useRef(stageValidity[0]);
  useEffect(() => {
    canGoOn.current = stageValidity[0];
  });
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const state: unknown = event.state;
      // An entry with no state isn't a step's, nor Next.js's: a jump within
      // the page made it, as "Skip to content" to #main does. The step stays
      // as it is. (Next.js's own handler leaves these alone too.)
      if (state === null) return;
      setStage(isDetailsEntry(state) && canGoOn.current ? 1 : 0);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  // Its entry only once: on it already (forward to it with nothing chosen
  // stays on the donation), another would make Back take two presses.
  const toDetails = () => {
    const state: unknown = window.history.state;
    if (!isDetailsEntry(state)) {
      window.history.pushState({ donationStage: 1 }, "");
    }
    setStage(1);
  };
  // Back through the history when the details have their entry there (not
  // when a draft opened the form on them), to stay in step with its buttons.
  const backToDonation = () => {
    const state: unknown = window.history.state;
    if (isDetailsEntry(state)) window.history.back();
    else setStage(0);
  };

  // A new step starts at the top of the form: on a phone, Next is far down.
  const sectionRef = useRef<HTMLElement>(null);
  const scrolledStage = useRef(stage);
  useEffect(() => {
    if (scrolledStage.current === stage) return;
    scrolledStage.current = stage;
    sectionRef.current?.scrollIntoView({ block: "start" });
  }, [stage]);

  // Back from the details, whichever way: either button or the browser's.
  const trackedStage = useRef(stage);
  useEffect(() => {
    if (trackedStage.current === 1 && stage === 0) {
      track("donation-form:went-back");
    }
    trackedStage.current = stage;
  }, [stage]);

  const paymentTitleId = useId();
  const donationFormId = useId();

  const money = (amount: number) =>
    withCurrency(
      formatAmountWithCents(amount, locale),
      props.global.currency,
      locale,
    );

  const donate = async () => {
    const donationData: Record<string, unknown> = {
      type: donation.type,
      firstName: donation.firstName,
      lastName: donation.lastName,
      email: donation.email,
      idCode: donation.idCode,
      bank: donation.bank,
      paymentMethod: donation.paymentMethod,
      // Only a choice the donor saw: a hidden box would turn the newsletter
      // back on for a returning donor who had turned it off.
      newsletter: props.newsletterText ? donation.newsletter : undefined,
      // Picks the language of the payment page, the thank-you page and emails.
      locale,
    };
    // Support comes out of the amount, as one of its lines: the total is the
    // amount chosen.
    donationData.amounts = donation.proportions
      .calculateAmounts(donation.amount, choices)
      .map(({ organizationInternalId, amount }) => ({
        organizationInternalId,
        amount: Math.round(amount * 100),
      }));
    donationData.amount = Math.round(donation.amount * 100);
    if (donation.companyDonation) {
      donationData.companyName = donation.companyName;
      donationData.companyCode = donation.companyCode;
    }
    if (donation.dedicateDonation && donation.type === "onetime") {
      donationData.dedicationName = donation.dedicationName;
      donationData.dedicationEmail = donation.dedicationEmail;
      donationData.dedicationMessage = donation.dedicationMessage;
    }

    const showError = (reason: "network" | "server", description: string) => {
      track("donation:failed", { type: donation.type, reason });
      stopSending();
      showModal({
        icon: "error",
        title: props.global.errorText ?? "Error",
        description,
      });
    };

    let response;
    try {
      response = await makeDonationRequest(donationData);
    } catch (error) {
      // Offline, or the request never got an answer.
      showError("network", String(error));
      return;
    }

    if (!response.ok) {
      showError("server", await describeErrorResponse(response));
      return;
    }

    let data;
    try {
      data = await readStrapiJson<{ redirectURL: string }>(response);
    } catch (error) {
      // An answer that isn't the JSON it should be
      showError("server", String(error));
      return;
    }
    if (donation.type === "onetime" && data.redirectURL) {
      // the draft stays until the thank-you page, in case the payment
      // doesn't go through
      rememberPaymentPage("donation");
      router.push(data.redirectURL);
      return;
    }
    // monthly: the donation is saved, and the donor goes on to their bank's
    // standing order, or gets its details
    clearDonationDraft();
    if (data.redirectURL) {
      await trackBeforeLeaving("recurring-donation:created", {
        amount: donation.amount,
      });
      router.push(data.redirectURL);
    } else {
      track("recurring-donation:created", { amount: donation.amount });
      setDonated(true);
    }
  };

  function trackSubmitted() {
    const onetime = donation.type === "onetime";
    track("donation:submitted", {
      type: donation.type,
      amount: donation.amount,
      amount_preset: amountOptions.some(
        ({ value }) => value === donation.amount,
      ),
      tip_percent: supportShare(donation.proportions),
      ...splitFacts(donation.proportions, causes, supportOrganization),
      payment_method: onetime
        ? donation.paymentMethod === "cardPayments"
          ? "card"
          : "bank"
        : undefined,
      company: donation.companyDonation,
      dedication: onetime && donation.dedicateDonation,
      newsletter: Boolean(props.newsletterText) && donation.newsletter,
      from_link: fromLink,
    });
  }

  const total = money(donation.amount);
  const typeText =
    donation.type === "recurring"
      ? props.recurringDonationText
      : props.singleDonationText;

  // Paying: the bank (monthly) or payment method (one-off), the newsletter,
  // the terms and Donate. On narrow screens Donate also says the total, as
  // the summary bar with it is a long way up by then.
  const payment = (
    <>
      {donation.type === "recurring" && (
        <BankChooser
          bankText={props.bankText}
          otherBankText={props.otherBankText}
          banks={props.banks}
          bank={donation.bank}
          setBank={(bank) => setDonation({ ...donation, bank })}
        />
      )}
      {donation.type === "onetime" && (
        <PaymentMethodChooser
          paymentMethod={donation.paymentMethod}
          setPaymentMethod={(paymentMethod) =>
            setDonation({ ...donation, paymentMethod })
          }
          label={props.paymentMethodText}
          paymentInitiationText={props.paymentInitiationText}
          cardPaymentsText={props.cardPaymentsText}
        />
      )}
      {props.newsletterText && (
        <CheckboxInput
          name="newsletter"
          label={props.newsletterText}
          description={props.newsletterDescriptionText}
          value={donation.newsletter}
          setValue={(newsletter) => setDonation({ ...donation, newsletter })}
        />
      )}
      <CheckboxInput
        name="terms"
        label={props.termsText}
        value={donation.acceptTerms}
        setValue={(acceptTerms) => setDonation({ ...donation, acceptTerms })}
      />
      <Button
        type="primary"
        size="lg"
        onClick={() => {
          if (sendingRef.current) return;
          sendingRef.current = true;
          setSending(true);
          trackSubmitted();
          donate();
        }}
        disabled={!canDonate || sending}
        buttonType="button"
        className="mt-2"
      >
        <span className="lg:hidden">{`${props.donateButtonText ?? ""} ${total}`}</span>
        <span className="hidden lg:inline">{props.donateButtonText}</span>
      </Button>
      {!canDonate && stillNeeded.length > 0 && props.stillNeededText && (
        <p className="-mt-2 text-center text-sm text-slate-500">
          {format(props.stillNeededText, { items: stillNeeded.join(", ") })}
        </p>
      )}
      {donation.type === "onetime" &&
        (props.paymentProviderText || props.paymentProviderLogo?.file) && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-center">
            {props.paymentProviderText && (
              <p className="text-sm text-slate-500">
                {props.paymentProviderText}
              </p>
            )}
            {props.paymentProviderLogo?.file && (
              <TintedImage
                data={props.paymentProviderLogo}
                className="h-4 bg-slate-400"
              />
            )}
          </div>
        )}
    </>
  );

  const lines = (className?: string) => (
    <DonationLines
      amount={donation.amount}
      proportions={donation.proportions}
      causes={causes}
      supportOrganization={supportOrganization}
      supportTitle={props.supportOptionText}
      money={money}
      emptyText={props.nothingChosenText}
      className={className}
    />
  );

  const totalLine = (
    <div className="flex items-baseline justify-between gap-3">
      <span className="font-semibold text-slate-900">
        {props.global.totalText}
      </span>
      <span className="text-2xl font-bold tracking-tight whitespace-nowrap text-primary-700">
        {total}
      </span>
    </div>
  );

  // On to the details, with Next or Enter in the form, once a cause is
  // chosen.
  const goOn = () => {
    if (!stageValidity[0]) return;
    start();
    track("donation-form:step-opened", {
      step: "info",
      type: donation.type,
    });
    toDetails();
  };

  // Until a cause is chosen, disabled, with what's missing said under it.
  // The form's submit button, wherever it is, for Enter in the form to press:
  // beside it in the summary on wide screens.
  const next = (
    <div className="mt-2 flex flex-col gap-2">
      <Button
        text={props.nextButtonText}
        type="primary"
        size="lg"
        disabled={!stageValidity[0]}
        buttonType="submit"
        form={donationFormId}
      />
      {donation.proportions.chosenKeys().length === 0 && (
        <p className="text-center text-sm text-slate-500">
          {props.chooseCauseText}
        </p>
      )}
    </div>
  );

  // Back from the details to the amount and causes: a link at the top, and
  // the button by the donation.
  const back = (
    <button
      type="button"
      onClick={backToDonation}
      className="-my-1.5 inline-flex cursor-pointer items-center gap-1.5 self-start py-1.5 text-sm font-semibold text-primary-700 hover:opacity-70"
    >
      <ArrowLeftIcon className="h-4 w-4" aria-hidden={true} />
      {props.backButtonText}
    </button>
  );
  const editDonation = (
    <button
      type="button"
      onClick={backToDonation}
      className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 self-start rounded-full border border-slate-400 bg-white px-3 py-1 text-[13px] font-semibold text-primary-700 hover:bg-primary-50"
    >
      <PencilIcon className="h-3.5 w-3.5" aria-hidden={true} />
      {props.editDonationText}
    </button>
  );

  // The names share a row. On narrow screens the summary bar heads the step:
  // the heading is there for screen readers only.
  const detailsFields = (
    <>
      <h2 className="sr-only text-3xl font-bold tracking-tight text-primary-700 lg:not-sr-only">
        {props.detailsText}
      </h2>
      <NameInput
        firstNameText={props.firstNameText}
        lastNameText={props.lastNameText}
        firstName={donation.firstName}
        lastName={donation.lastName}
        setFirstName={(firstName) => setDonation({ ...donation, firstName })}
        setLastName={(lastName) => setDonation({ ...donation, lastName })}
        setValidity={setValidity}
        requiredFieldText={props.requiredFieldText}
        sideBySide={true}
        // The step starts with the donation above the fields: a cursor in
        // them would scroll past it and, on a phone, open the keyboard.
        autoFocus={false}
      />
      <EmailInput
        emailText={props.emailText}
        email={donation.email}
        setEmail={(email) => setDonation({ ...donation, email })}
        setValidity={setValidity}
        requiredFieldText={props.requiredFieldText}
        invalidText={props.emailErrorText}
      />
      <IdCodeInput
        idCodeText={props.idCodeText}
        idCodeDescription={props.idCodeDescription}
        idCode={donation.idCode}
        setIdCode={(idCode) => setDonation({ ...donation, idCode })}
        setValidity={setValidity}
        invalidText={props.idCodeErrorText}
      />
      <CompanyInput
        donateAsCompanyText={props.donateAsCompanyText}
        companyDonation={donation.companyDonation}
        setCompanyDonation={(companyDonation) =>
          setDonation({ ...donation, companyDonation })
        }
        companyNameText={props.companyNameText}
        companyName={donation.companyName}
        setCompanyName={(companyName) =>
          setDonation({ ...donation, companyName })
        }
        companyCodeText={props.companyCodeText}
        companyCode={donation.companyCode}
        setCompanyCode={(companyCode) =>
          setDonation({ ...donation, companyCode })
        }
        setValidity={setValidity}
        requiredFieldText={props.requiredFieldText}
      />
      {donation.type === "onetime" && (
        <DedicationInput
          dedicateDonationText={props.dedicateDonationText}
          dedicateDonation={donation.dedicateDonation}
          setDedicateDonation={(dedicateDonation) =>
            setDonation({ ...donation, dedicateDonation })
          }
          dedicationNameText={props.dedicationNameText}
          dedicationName={donation.dedicationName}
          setDedicationName={(dedicationName) =>
            setDonation({ ...donation, dedicationName })
          }
          dedicationEmailText={props.dedicationEmailText}
          dedicationEmail={donation.dedicationEmail}
          setDedicationEmail={(dedicationEmail) =>
            setDonation({ ...donation, dedicationEmail })
          }
          dedicationMessageText={props.dedicationMessageText}
          dedicationMessage={donation.dedicationMessage}
          setDedicationMessage={(dedicationMessage) =>
            setDonation({ ...donation, dedicationMessage })
          }
          setValidity={setValidity}
          requiredFieldText={props.requiredFieldText}
          emailInvalidText={props.emailErrorText}
        />
      )}
    </>
  );

  // The form, on the page's own background: no card around it.
  const formClasses = "flex w-full flex-col gap-4";

  return (
    <section
      ref={sectionRef}
      className="flex h-full grow scroll-mt-24 items-start justify-center bg-white px-4 pt-6 pb-24 sm:px-8 sm:pt-16 sm:pb-32 lg:items-stretch lg:py-0"
    >
      <h1 className="sr-only">{props.page.metadata?.title}</h1>
      {!donated && stage === 0 && (
        <div className="flex w-full max-w-lg flex-col gap-8 lg:grid lg:max-w-5xl lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-12">
          <form
            id={donationFormId}
            className={classes(formClasses, "lg:pt-16 lg:pb-32")}
            onSubmit={(event) => {
              event.preventDefault();
              goOn();
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <h2 className="text-2xl font-bold tracking-tight text-primary-700 sm:text-3xl">
                {props.title}
              </h2>
              {props.giftLinkText && props.giftFormPath && (
                <Button
                  type="text"
                  size="link"
                  href={props.giftFormPath}
                  analyticsId="donation-form-gift-link"
                  arrow={true}
                  className="text-sm text-primary-700"
                >
                  <GiftIcon aria-hidden={true} className="h-4 w-4" />
                  {props.giftLinkText}
                </Button>
              )}
            </div>
            <DonationTypeChooser
              donationType={donation.type}
              setDonationType={(type) => setDonation({ ...donation, type })}
              label={props.donationTypeText}
              recurringDonationText={props.recurringDonationText}
              singleDonationText={props.singleDonationText}
            />
            <AmountChooser
              amount={donation.amount}
              setAmount={(amount) => setDonation({ ...donation, amount })}
              amountText={props.amountText}
              amountOptions={amountOptions}
              otherAmountText={props.otherAmountText}
              otherAmountOptionText={props.otherAmountOptionText}
              currency={props.global.currency}
              setValidity={setValidity}
            />
            <CauseChooser
              causes={causes}
              supportOrganization={supportOrganization}
              proportions={donation.proportions}
              setProportions={(proportions) =>
                setDonation({ ...donation, proportions })
              }
              amount={donation.amount}
              money={money}
              texts={causeChooserTexts(props, props.global)}
              locale={locale}
            />
            {/* Narrow screens: the total and Next end the form. Wide ones
                have them in the summary beside it. */}
            <div className="mt-2 flex flex-col gap-4 lg:hidden">
              {totalLine}
              {next}
            </div>
          </form>
          {/* A line down the side of the form, from the header to the
              footer: on wide screens the section has no space above and
              below, the columns do. The summary keeps in view as the form
              scrolls past. */}
          <div className="hidden lg:block lg:border-l lg:border-slate-300 lg:pt-16 lg:pb-32 lg:pl-12">
            <div className="lg:sticky lg:top-24">
              <DonationOverview
                title={props.overviewTitle}
                typeText={typeText}
                lines={lines("border-y border-slate-200")}
                totalText={props.global.totalText}
                total={total}
              >
                {next}
              </DonationOverview>
            </div>
          </div>
        </div>
      )}
      {!donated && stage === 1 && (
        // One layout at every width, arranged by CSS, so that crossing the
        // wide breakpoint (a tablet turned) keeps the fields as they are,
        // with what's being typed and the focus. On narrow screens: one
        // column, the summary bar on top and paying under the fields. On wide
        // ones: the donation and paying beside them, with a line between.
        <div className="grid w-full max-w-lg gap-4 lg:max-w-5xl lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-x-12 lg:gap-y-0">
          <form
            className={classes(formClasses, "lg:pt-16 lg:pb-32")}
            onSubmit={(event) => event.preventDefault()}
          >
            {back}
            {unconfirmed && (
              <PaymentPendingNotice text={props.paymentPendingText} />
            )}
            <div className="flex flex-col gap-4 lg:hidden">
              <SummaryBar
                title={props.overviewTitle}
                typeText={typeText}
                total={total}
              >
                {lines()}
              </SummaryBar>
              <div className="-mt-1 flex">{editDonation}</div>
            </div>
            {detailsFields}
          </form>
          {/* Its own column on wide screens; on narrow ones its parts join
              the one under the form, where only paying shows. */}
          <div className="contents lg:block lg:border-l lg:border-slate-300 lg:pt-16 lg:pb-32 lg:pl-12">
            <div className="hidden lg:block">
              <DonationOverview
                title={props.overviewTitle}
                typeText={typeText}
                lines={lines("border-y border-slate-200")}
                edit={editDonation}
                totalText={props.global.totalText}
                total={total}
              />
            </div>
            <section
              aria-labelledby={paymentTitleId}
              className="mt-2 flex flex-col gap-5 border-t border-slate-200 pt-6 lg:mt-6"
            >
              <h3
                id={paymentTitleId}
                className="text-xl leading-6 font-semibold tracking-tight text-primary-700 lg:sr-only"
              >
                {props.paymentTitle}
              </h3>
              {payment}
            </section>
          </div>
        </div>
      )}
      {donated && (
        <div className="flex max-w-lg flex-col gap-4 lg:pt-16 lg:pb-32">
          <Markdown className="prose w-full prose-primary">
            {format(props.recurringDonationGuide ?? "", {
              amount: withCurrency(
                formatAmount(donation.amount, locale),
                props.global.currency,
                locale,
              ),
            })}
          </Markdown>
        </div>
      )}
      <Modal
        open={modalOpen}
        data={modalData}
        setOpen={setModalOpen}
        closeText={props.global.closeText ?? ""}
      />
    </section>
  );
}
