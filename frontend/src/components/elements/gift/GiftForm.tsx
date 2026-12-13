"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Dialog, DialogBackdrop, DialogPanel } from "@headlessui/react";
import {
  ArrowLeftIcon,
  EyeIcon,
  PencilIcon,
} from "@heroicons/react/24/outline";
import Button from "../Button";
import Modal from "@/components/Modal";
import type { ModalData } from "@/components/Modal";
import AmountChooser from "../forms/AmountChooser";
import CauseChooser, {
  activeCauses,
  causeChooserTexts,
} from "../forms/CauseChooser";
import CheckboxInput from "../forms/CheckboxInput";
import CompanyInput from "../forms/CompanyInput";
import EmailInput from "../forms/EmailInput";
import IdCodeInput from "../forms/IdCodeInput";
import NameInput from "../forms/NameInput";
import PaymentMethodChooser from "../forms/PaymentMethodChooser";
import TextInput, { requiredText } from "../forms/TextInput";
import TextareaInput from "../forms/TextareaInput";
import GiftBox from "./GiftBox";
import GiftPreview, {
  type PreviewRequest,
  type PreviewValues,
} from "./GiftPreview";
import { Skeleton } from "./GiftPage";
import GiftSteps from "./GiftSteps";
import { GiftChoice } from "./GiftOpen";
import TintedImage from "../TintedImage";
import Proportions from "@/utils/proportions";
import { splitChoices } from "@/utils/donation-amounts";
import { makeDonationRequest } from "@/utils/donation";
import {
  canArrive,
  daysAfter,
  estonianNow,
  giftDay,
  giftSettings,
  proportionsOfSplit,
  splitByPercent,
  validatePhone,
  type GiftChooser,
  type GiftOptions,
  type GiftView,
  type GiftWrapper,
} from "@/utils/gift";
import { keptCauseKeys } from "@/utils/donation-draft";
import {
  giftDraftJson,
  loadGiftDraft,
  parseGiftDraft,
  saveGiftDraft,
  type GiftDraft,
  type GiftState,
} from "@/utils/gift-draft";
import { LANGUAGES, localeOf, type Locale } from "@/utils/locale";
import { rememberPaymentPage } from "@/utils/payment-return";
import { formatAmount, withCurrency } from "@/utils/money";
import { classes } from "@/utils/react";
import {
  describeErrorResponse,
  getStrapiURL,
  readStrapiJson,
} from "@/utils/strapi";
import { isRecord } from "@/utils/object";
import {
  format,
  listedLabel,
  validateEmail,
  validatePrice,
  withoutNote,
} from "@/utils/string";
import { track } from "@/utils/analytics";
import { type Needed, unfinished, useWhenLeft } from "@/utils/unfinished";
import { uiText, wrapperName } from "@/utils/ui-text";
import type {
  StrapiDonationSection,
  StrapiGiftForm,
  StrapiGlobal,
} from "@/types/generated/strapi";
import PaymentPendingNotice, {
  useUnconfirmedPayment,
} from "@/components/elements/PaymentPendingNotice";

interface GiftFormProps {
  section: StrapiDonationSection;
  texts: StrapiGiftForm;
  global: StrapiGlobal;
  /** The gift form's section in each language it has, for the preview */
  sections: Partial<Record<Locale, StrapiDonationSection>>;
  /** Whether it keeps a draft, and picks it up again: in the browser */
  keepsDraft: boolean;
}

/** The hours an email can be set to arrive at. */
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** The longest messages, until the backend says (see its utils/gift). */
const MESSAGE_MAX_LENGTH = { email: 500, call: 200 };

// The steps, as analytics name them
const GIFT_STEPS = ["gift", "donation", "details"] as const;

/** The step a history entry is for: 0 for one not of a step. */
function stepOf(state: unknown): number {
  return isRecord(state) && typeof state.giftStep === "number"
    ? state.giftStep
    : 0;
}

/** The step the form opened at, for the history entries it made from there */
function baseOf(state: unknown): number {
  return isRecord(state) && typeof state.giftBase === "number"
    ? state.giftBase
    : 0;
}

/** The width at which the preview is beside the form (Tailwind's lg). */
const WIDE = "(min-width: 64rem)";

function subscribeToWidth(onChange: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** The day a gift is first set to arrive on: Christmas Eve, or tomorrow. */
function firstDay(scheduleDays: number) {
  const today = estonianNow().date;
  const christmasEve = `${today.slice(0, 4)}-12-24`;
  return christmasEve > today &&
    christmasEve <= daysAfter(today, scheduleDays - 1)
    ? christmasEve
    : daysAfter(today, 1);
}

interface ChoiceProps<T extends string> {
  name: string;
  legend: string | null;
  options: { value: T; label: string | null }[];
  value: T;
  setValue: (value: T) => void;
}

/** A choice between a few, as radio buttons in a row. */
function Choice<T extends string>({
  name,
  legend,
  options,
  value,
  setValue,
}: ChoiceProps<T>) {
  return (
    <fieldset>
      <legend className="text-sm leading-6 font-medium text-slate-900">
        {legend}
      </legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={classes(
              value === option.value
                ? "bg-primary-50 ring-2 ring-primary-600"
                : "bg-white ring-1 ring-slate-400",
              "flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-900 ring-inset",
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => setValue(option.value)}
              className="h-4 w-4 cursor-pointer border-slate-400 text-primary-600 checked:border-transparent focus:ring-primary-600"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** How wide a gift box is drawn in a paper's swatch, before it's shrunk. */
const SWATCH_BOX_WIDTH = 320;

interface PaperPickerProps {
  legend: string | null;
  papers: GiftWrapper[];
  chosen: string;
  choose: (paper: string) => void;
  locale: Locale;
}

/**
 * The papers, each as a swatch of the box as the email has it, in a grid as
 * wide as the form: three to a row, or all six once it's wide enough. The
 * box is drawn full size and shrunk to its swatch's width.
 */
function PaperPicker({
  legend,
  papers,
  chosen,
  choose,
  locale,
}: PaperPickerProps) {
  const grid = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.25);
  useLayoutEffect(() => {
    const element = grid.current;
    if (!element) return;
    // The first swatch as it is now, to the fraction of a pixel, so the
    // box fills it with no sliver to spare
    const update = () => {
      const swatch = element.querySelector("label");
      if (swatch) {
        setScale(swatch.getBoundingClientRect().width / SWATCH_BOX_WIDTH);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <fieldset className="@container">
      <legend className="text-sm leading-6 font-medium text-slate-900">
        {legend}
      </legend>
      <div ref={grid} className="mt-2 grid grid-cols-3 gap-2.5 @md:grid-cols-6">
        {papers.map((paper) => (
          <label
            key={paper.id}
            className={classes(
              chosen === paper.id
                ? "ring-3 ring-primary-600 ring-offset-2"
                : "ring-1 ring-slate-300",
              "relative block aspect-4/3 cursor-pointer overflow-hidden rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-primary-600",
            )}
          >
            <input
              type="radio"
              name="wrapper"
              value={paper.id}
              checked={chosen === paper.id}
              onChange={() => choose(paper.id)}
              className="sr-only"
            />
            <span className="sr-only">{wrapperName(locale, paper.id)}</span>
            <span
              className="absolute top-0 left-0 block origin-top-left"
              style={{ width: SWATCH_BOX_WIDTH, transform: `scale(${scale})` }}
              aria-hidden={true}
            >
              <GiftBox wrapper={paper} opened={false} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The gift form: whom the donation is for and how they hear of it, then
 * the amount and, if it's the donor's to choose, where it goes, then the
 * donor's details and paying. Beside it, what the recipient will get.
 */
export default function GiftForm({
  section,
  texts,
  global,
  sections,
  keepsDraft,
}: GiftFormProps) {
  const router = useRouter();
  const locale = localeOf(global);
  const ui = uiText(locale);
  const { data: options } = useSWR("gift-options", async () => {
    const response = await fetch(getStrapiURL("/api/gift/options"));
    if (!response.ok) throw new Error(String(response.status));
    return readStrapiJson<GiftOptions>(response);
  });
  // The preview is beside the form on a wide screen, and over it, when
  // asked for, on a narrow one: only one of them is there at a time.
  const wide = useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
  const scheduleDays = options?.scheduleDays ?? 31;
  // Until the backend says (see its utils/gift)
  const limits = {
    scheduleDays,
    callTodayUntilHour: options?.callTodayUntilHour ?? 18,
  };

  const causes = useMemo(() => activeCauses(section), [section]);
  const supportOrganization = global.tipOrganizationInternalId;
  const choices = splitChoices(causes, supportOrganization);
  const amountOptions = [section.amount1, section.amount2, section.amount3]
    .filter((a): a is number => a !== null)
    .map((value) => ({
      value,
      label: withCurrency(value, global.currency, locale),
    }));
  // As the backend reads them; the section shows no form without them
  const settings = giftSettings(global);
  const minimum = settings?.minimum ?? 0;
  const chooseDays = settings?.chooseDays ?? 0;

  // The form as the visitor left it in this tab, or afresh
  const { toKept, fromKept } = useMemo(
    () => keptCauseKeys(causes.data),
    [causes],
  );
  const [initial] = useState(() => {
    const fresh: GiftDraft = {
      stage: 0,
      gift: {
        recipientName: "",
        senderName: "",
        delivery: "email",
        recipientEmail: "",
        recipientPhone: "",
        message: "",
        locale,
        sendNow: true,
        sendDate: firstDay(scheduleDays),
        sendHour: 9,
        wrapper: "red-dots",
        chooser: "donor",
      },
      donation: {
        amount: amountOptions[1]?.value ?? amountOptions[0]?.value ?? minimum,
        proportions: Proportions.fromStrapiDataNoneChosen(choices.data),
        firstName: "",
        lastName: "",
        email: "",
        idCode: "",
        companyDonation: false,
        companyName: "",
        companyCode: "",
        paymentMethod: "paymentInitiation",
        // Asked, not assumed
        newsletter: false,
        acceptTerms: false,
      },
      // Where a gift the recipient chooses for goes if they don't: the
      // donor's own split, once they change the site's.
      ownFallback: false,
    };
    const draft = keepsDraft
      ? parseGiftDraft(loadGiftDraft(), toKept(fresh.donation.proportions))
      : null;
    return draft
      ? {
          ...draft,
          donation: {
            ...draft.donation,
            proportions: fromKept(draft.donation.proportions),
          },
        }
      : fresh;
  });
  const [gift, setGift] = useState(initial.gift);
  const [donation, setDonation] = useState(initial.donation);
  const [ownFallback, setOwnFallback] = useState(initial.ownFallback);
  // Back from the bank with a payment that may yet go through
  const unconfirmed = useUnconfirmedPayment(keepsDraft);
  // Of the fields a draft reopened at a later step doesn't show: what they
  // say of themselves once they're shown
  const [validity, setValidity] = useState<Record<string, boolean>>(() => ({
    recipientEmail: validateEmail(initial.gift.recipientEmail),
    amount: validatePrice(String(initial.donation.amount)),
  }));
  const [stage, setStage] = useState(initial.stage);
  // Paying is asked for once: a second click, before the page has drawn
  // the first, finds it under way.
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  // Back from the bank, a page the browser kept as it was can be paid again
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      submittingRef.current = false;
      setSubmitting(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
  // Kept as the visitor goes, but only once they change something. Their
  // first change to what's filled in, the terms too but not the step, is
  // the form started, once each time it's opened.
  const keptDraft = useRef<string | null>(null);
  const filledIn = useRef<string | null>(null);
  const started = useRef(false);
  // Started: from then on, until it's sent, leaving it is counted
  const [unsent, setUnsent] = useState(false);
  useEffect(() => {
    const draft = {
      stage,
      gift,
      donation: { ...donation, proportions: toKept(donation.proportions) },
      ownFallback,
    };
    const draftJson = giftDraftJson(draft);
    if (keptDraft.current !== null && draftJson !== keptDraft.current) {
      if (keepsDraft) saveGiftDraft(draftJson);
    }
    keptDraft.current = draftJson;
    const filled = giftDraftJson({ ...draft, stage: 0 }) + donation.acceptTerms;
    if (filledIn.current !== null && filled !== filledIn.current) {
      if (!started.current) {
        started.current = true;
        setUnsent(true);
        track("gift-form:started");
      }
    }
    filledIn.current = filled;
  }, [keepsDraft, stage, gift, donation, ownFallback, toKept]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalData, setModalData] = useState<ModalData>({});

  const update = (changes: Partial<GiftState>) =>
    setGift((current) => ({ ...current, ...changes }));

  // A call is only ever on a day; an email can go as soon as it's paid.
  const sendNow = gift.delivery === "email" && gift.sendNow;
  // The recipient chooses only an email gift: a call says where it went.
  const chooser: GiftChooser =
    gift.delivery === "email" ? gift.chooser : "donor";
  // Whose split the donation is made with: the donor's, or the site's.
  const donorSplit = chooser === "donor" || ownFallback;
  const messageMax =
    options?.messageMaxLength[gift.delivery] ??
    MESSAGE_MAX_LENGTH[gift.delivery];
  const whenValid =
    sendNow || canArrive(gift.delivery, gift.sendDate, gift.sendHour, limits);
  // A paper the site still has: a draft's may since have gone
  const paperOffered =
    gift.delivery !== "email" ||
    !options ||
    options.wrappers.some(({ id }) => id === gift.wrapper);

  const stageValidity = [
    Boolean(gift.recipientName.trim()) &&
      Boolean(gift.senderName.trim()) &&
      (gift.delivery === "email"
        ? Boolean(validity.recipientEmail)
        : validatePhone(gift.recipientPhone)) &&
      gift.message.length <= messageMax &&
      whenValid &&
      paperOffered,
    Boolean(validity.amount) &&
      donation.amount >= minimum &&
      (!donorSplit || donation.proportions.chosenKeys().length > 0),
    ["firstName", "lastName", "email", "idCode", "company"].every(
      (key) => validity[key],
    ) && donation.acceptTerms,
  ];

  // What the step still waits for, said under its button, in the order the
  // step asks: by the fields' labels (the ID code's without "(optional)",
  // "Kellelt?" without its question mark).
  // Its analytics name too, and whether it's empty or holds something that
  // won't do.
  const company = donation.companyDonation;
  const need = (
    field: string,
    blocking: boolean,
    value: string,
    label: string | null,
  ): Needed => ({ field, blocking, empty: !value.trim(), label });
  const needed: Needed[][] = [
    [
      need(
        "recipient_name",
        !gift.recipientName.trim(),
        gift.recipientName,
        texts.recipientNameText,
      ),
      need(
        "sender_name",
        !gift.senderName.trim(),
        gift.senderName,
        texts.senderNameText,
      ),
      gift.delivery === "email"
        ? need(
            "recipient_email",
            !validity.recipientEmail,
            gift.recipientEmail,
            texts.recipientEmailText,
          )
        : need(
            "recipient_phone",
            !validatePhone(gift.recipientPhone),
            gift.recipientPhone,
            texts.recipientPhoneText,
          ),
      {
        field: "message",
        blocking: gift.message.length > messageMax,
        empty: false,
        label: texts.messageText,
      },
      {
        field: "time",
        blocking: !whenValid,
        empty: false,
        label: gift.delivery === "call" ? texts.whenText : texts.dateText,
      },
      {
        field: "wrapper",
        blocking: !paperOffered,
        empty: false,
        label: texts.wrapperText,
      },
    ],
    [
      {
        field: "amount",
        blocking: !validity.amount || donation.amount < minimum,
        empty: !donation.amount,
        label: section.amountText,
      },
      // Said by the cause chooser itself, not under the button
      {
        field: "cause",
        blocking: donorSplit && donation.proportions.chosenKeys().length === 0,
        empty: true,
        label: null,
      },
    ],
    [
      need(
        "first_name",
        !validity.firstName,
        donation.firstName,
        section.firstNameText,
      ),
      need(
        "last_name",
        !validity.lastName,
        donation.lastName,
        section.lastNameText,
      ),
      need("email", !validity.email, donation.email, section.emailText),
      need(
        "id_code",
        !validity.idCode,
        donation.idCode,
        withoutNote(section.idCodeText),
      ),
      need(
        "company_name",
        company && !validity.companyName,
        donation.companyName,
        section.companyNameText,
      ),
      need(
        "company_code",
        company && !validity.companyCode,
        donation.companyCode,
        section.companyCodeText,
      ),
      {
        field: "terms",
        blocking: !donation.acceptTerms,
        empty: true,
        label: section.termsNeededText,
      },
    ],
  ];
  const stillNeeded = (needed[stage] ?? []).flatMap(({ blocking, label }) =>
    blocking && label ? [listedLabel(label)] : [],
  );
  useWhenLeft(unsent && !submitting, () => {
    track("gift-form:left", {
      step: GIFT_STEPS[stage] ?? "details",
      ...unfinished(needed[stage] ?? []),
    });
  });

  // Each step after the first has an entry in the browser's history, so
  // its Back goes a step back, as the form's own does, not off the form.
  const validSteps = useRef(stageValidity);
  useEffect(() => {
    validSteps.current = stageValidity;
  });
  // The entry the form opens on is the step it opens at, which a draft can
  // make a later one: the steps before that have no entries of their own,
  // and each entry says which step the form opened at (giftBase). Reloaded
  // on its own step's entry, it keeps it, with the entries before it. Only
  // once React has hydrated the page: the form made then, without a draft,
  // may be made anew with one.
  useEffect(() => {
    if (!keepsDraft) return;
    const state: unknown = window.history.state;
    const entryStep =
      isRecord(state) && typeof state.giftStep === "number"
        ? state.giftStep
        : null;
    if (entryStep === initial.stage) return;
    if (entryStep !== null || initial.stage > 0) {
      window.history.replaceState(
        { giftStep: initial.stage, giftBase: initial.stage },
        "",
      );
    }
  }, [keepsDraft, initial.stage]);
  // A step before the one the form opened at, gone back to: its entry is
  // the one it opened on, which then becomes that step's
  const backTo = useRef<number | null>(null);
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const state: unknown = event.state;
      // An entry with no state is a jump within the page, as "Skip to
      // content" makes: the step stays.
      if (state === null) return;
      if (backTo.current !== null) {
        const step = backTo.current;
        backTo.current = null;
        window.history.replaceState({ giftStep: step, giftBase: step }, "");
        setStage(step);
        return;
      }
      const step = stepOf(state);
      // Forward to a step only as far as the ones before it are filled in
      const open = validSteps.current.findIndex((valid) => !valid);
      setStage(open === -1 ? step : Math.min(step, open));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const toStep = (step: number) => {
    if (step > stage) {
      track("gift-form:step-opened", {
        step: step === 1 ? "donation" : "details",
      });
      window.history.pushState(
        { giftStep: step, giftBase: baseOf(window.history.state) },
        "",
      );
      setStage(step);
    } else if (step < stage && stepOf(window.history.state) === stage) {
      // Back through the steps' entries, to stay in step with the browser,
      // as far as there are any
      const base = baseOf(window.history.state);
      if (step >= base) {
        window.history.go(step - stage);
      } else if (base < stage) {
        backTo.current = step;
        window.history.go(base - stage);
      } else {
        window.history.replaceState({ giftStep: step, giftBase: step }, "");
        setStage(step);
      }
    } else {
      setStage(step);
    }
  };

  const money = (cents: number) =>
    withCurrency(formatAmount(cents / 100, locale), global.currency, locale);
  const amountCents = Math.round(donation.amount * 100);

  // The preview is in the recipient's language, which may not be the
  // page's: its texts, amounts and the organizations' names.
  const recipientSection = sections[gift.locale] ?? section;
  const recipientTexts = recipientSection.gift ?? texts;
  const recipientMoney = (cents: number) =>
    withCurrency(
      formatAmount(cents / 100, gift.locale),
      global.currency,
      gift.locale,
    );
  const titleOf = (internalId: string) =>
    internalId === supportOrganization
      ? (recipientSection.supportOptionText ?? internalId)
      : (activeCauses(recipientSection)
          .data.flatMap((cause) => cause.organizations)
          .find((organization) => organization.internalId === internalId)
          ?.title ?? internalId);
  const defaultPercents = settings?.defaultSplit ?? [];
  const defaultSplit = splitByPercent(amountCents, defaultPercents).map(
    (share) => ({
      ...share,
      title: titleOf(share.organizationInternalId),
    }),
  );

  const changeFallback = () => {
    setDonation((current) => ({
      ...current,
      proportions: proportionsOfSplit(choices, defaultPercents),
    }));
    setOwnFallback(true);
  };

  const donorAmounts = () =>
    donation.proportions
      .calculateAmounts(donation.amount, choices)
      .map(({ organizationInternalId, amount }) => ({
        organizationInternalId,
        amount: Math.round(amount * 100),
      }));

  const giftData = {
    delivery: gift.delivery,
    recipientName: gift.recipientName,
    senderName: gift.senderName,
    recipientEmail: gift.delivery === "email" ? gift.recipientEmail : undefined,
    recipientPhone: gift.delivery === "call" ? gift.recipientPhone : undefined,
    message: gift.message,
    wrapper: gift.delivery === "email" ? gift.wrapper : undefined,
    locale: gift.locale,
    sendNow,
    sendDate: sendNow ? undefined : gift.sendDate,
    sendHour: gift.delivery === "email" && !sendNow ? gift.sendHour : undefined,
    chooser,
  };

  const wrapper = options?.wrappers.find(({ id }) => id === gift.wrapper);
  const recipientName = gift.recipientName.trim();
  const senderName = gift.senderName.trim();
  // What's typed goes into the preview as it's typed; the backend is asked
  // again only for what changes how the email looks.
  const previewRequest: PreviewRequest | null =
    gift.delivery === "email"
      ? {
          // Not the paper, which the preview switches itself
          gift: {
            locale: gift.locale,
            chooser,
          },
          amounts: chooser === "donor" ? donorAmounts() : [],
        }
      : null;
  const previewValues: PreviewValues = {
    recipientName,
    senderName,
    message: gift.message.trim(),
    amount: recipientMoney(amountCents),
  };
  const previewPage: GiftView | null =
    gift.delivery === "email" && chooser === "recipient" && wrapper
      ? {
          recipientName,
          senderName,
          message: gift.message || null,
          amount: amountCents,
          locale: gift.locale,
          wrapper,
          chooser,
          choosing: true,
          chooseBy: null,
          chosenBy: null,
          split: ownFallback
            ? donorAmounts().map((share) => ({
                ...share,
                title: titleOf(share.organizationInternalId),
              }))
            : defaultSplit,
        }
      : null;
  const call =
    gift.delivery === "call"
      ? {
          phone: gift.recipientPhone.trim() || <Skeleton />,
          name: recipientName || <Skeleton />,
          donor: senderName || <Skeleton />,
          amount: recipientMoney(amountCents),
          message: gift.message.trim(),
          // Nothing to say for a date cleared from its field
          date: /^\d{4}-\d{2}-\d{2}$/.test(gift.sendDate) ? (
            giftDay(new Date(`${gift.sendDate}T12:00:00Z`), gift.locale)
          ) : (
            <Skeleton />
          ),
          // Where it goes, as the donor chooses it in the next step
          split: donorAmounts()
            .map(
              ({ organizationInternalId, amount }) =>
                `${titleOf(organizationInternalId)} ${recipientMoney(amount)}`,
            )
            .join(", ") || <Skeleton />,
        }
      : null;

  // A new step starts at the top of the form: on a phone, Next is far down.
  // The step takes the focus the button it was asked for with had, so that
  // a keyboard or a screen reader goes on from its start; not a field in
  // it, which on a phone would open the keyboard over it.
  const formRef = useRef<HTMLDivElement>(null);
  const fieldsRef = useRef<HTMLFormElement>(null);
  const shownStage = useRef(stage);
  useEffect(() => {
    if (shownStage.current === stage) return;
    shownStage.current = stage;
    formRef.current?.scrollIntoView({ block: "start" });
    fieldsRef.current?.focus({ preventScroll: true });
  }, [stage]);

  const donate = async () => {
    if (submittingRef.current) return;
    // A step before this one that no longer holds, as a time picked on the
    // first that has passed while the rest was filled in, or a draft's paper
    // or amount the site no longer takes: back to it, where it says so.
    const open = stageValidity.findIndex((valid) => !valid);
    if (open !== -1 && open < stage) {
      toStep(open);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    track("gift:submitted", {
      amount: donation.amount,
      delivery: gift.delivery,
      chooser,
      scheduled: !sendNow,
      wrapper: gift.delivery === "email" ? gift.wrapper : undefined,
      own_fallback: chooser === "recipient" && ownFallback,
      amount_preset: amountOptions.some(
        ({ value }) => value === donation.amount,
      ),
      payment_method:
        donation.paymentMethod === "cardPayments" ? "card" : "bank",
      company: donation.companyDonation,
      newsletter: Boolean(section.newsletterText) && donation.newsletter,
    });
    const showError = (reason: "network" | "server", description: string) => {
      submittingRef.current = false;
      setSubmitting(false);
      track("gift:failed", { reason });
      setModalData({
        icon: "error",
        title: global.errorText ?? "Error",
        description,
      });
      setModalOpen(true);
    };
    let response;
    try {
      response = await makeDonationRequest({
        type: "onetime",
        firstName: donation.firstName,
        lastName: donation.lastName,
        email: donation.email,
        idCode: donation.idCode,
        ...(donation.companyDonation && {
          companyName: donation.companyName,
          companyCode: donation.companyCode,
        }),
        paymentMethod: donation.paymentMethod,
        newsletter: section.newsletterText ? donation.newsletter : undefined,
        locale,
        amount: amountCents,
        // Without the donor's split, the backend gives the default one.
        amounts: donorSplit ? donorAmounts() : [],
        gift: giftData,
      });
    } catch (error) {
      showError("network", String(error));
      return;
    }
    if (!response.ok) {
      showError("server", await describeErrorResponse(response));
      return;
    }
    const data = await readStrapiJson<{ redirectURL?: string }>(response);
    if (data.redirectURL) {
      // the draft stays until the thank-you page, in case the payment
      // doesn't go through
      rememberPaymentPage("gift");
      router.push(data.redirectURL);
    } else {
      showError("server", "");
    }
  };

  const formId = useId();
  const stepTitles = [
    texts.stepGiftText,
    texts.stepDonationText,
    section.detailsText,
  ];

  const back = (
    <button
      type="button"
      onClick={() => toStep(stage - 1)}
      className="-my-1.5 inline-flex cursor-pointer items-center gap-1.5 self-start py-1.5 text-sm font-semibold text-primary-700 hover:opacity-70"
    >
      <ArrowLeftIcon className="h-4 w-4" aria-hidden={true} />
      {section.backButtonText}
    </button>
  );

  const giftStep = (
    <>
      <TextInput
        name="recipientName"
        value={gift.recipientName}
        setValue={(recipientName) => update({ recipientName })}
        setValidity={setValidity}
        isValid={(value) => value.trim() !== ""}
        label={texts.recipientNameText}
        errorText={requiredText(
          section.requiredFieldText,
          texts.recipientNameText,
        )}
        maxLength={128}
        autoComplete="off"
      />
      <TextInput
        name="senderName"
        value={gift.senderName}
        setValue={(senderName) => update({ senderName })}
        setValidity={setValidity}
        isValid={(value) => value.trim() !== ""}
        label={texts.senderNameText}
        errorText={requiredText(
          section.requiredFieldText,
          texts.senderNameText,
        )}
        maxLength={128}
        autoComplete="name"
      />
      <Choice
        name="delivery"
        legend={texts.deliveryText}
        options={[
          { value: "email", label: texts.emailDeliveryText },
          { value: "call", label: texts.callDeliveryText },
        ]}
        value={gift.delivery}
        setValue={(delivery) => update({ delivery })}
      />
      {gift.delivery === "email" ? (
        <EmailInput
          name="recipientEmail"
          emailText={texts.recipientEmailText}
          email={gift.recipientEmail}
          setEmail={(recipientEmail) => update({ recipientEmail })}
          setValidity={setValidity}
          autoComplete="off"
          requiredFieldText={section.requiredFieldText}
          invalidText={section.emailErrorText}
        />
      ) : (
        <>
          {texts.callDescription && (
            <p className="-mt-1 text-sm text-slate-600">
              {texts.callDescription}
            </p>
          )}
          <TextInput
            name="recipientPhone"
            value={gift.recipientPhone}
            setValue={(recipientPhone) => update({ recipientPhone })}
            setValidity={setValidity}
            isValid={validatePhone}
            label={texts.recipientPhoneText}
            errorText={
              gift.recipientPhone === ""
                ? requiredText(
                    section.requiredFieldText,
                    texts.recipientPhoneText,
                  )
                : texts.phoneErrorText
            }
            maxLength={32}
            autoComplete="off"
          />
        </>
      )}
      {texts.contactDeletionText && (
        <p className="-mt-3 text-xs text-slate-500">
          {texts.contactDeletionText}
        </p>
      )}
      <div>
        <TextareaInput
          name="giftMessage"
          value={gift.message}
          setValue={(message) => update({ message })}
          setValidity={setValidity}
          isValid={(value) => value.length <= messageMax}
          label={texts.messageText}
          maxLength={messageMax}
          rows={gift.delivery === "call" ? 3 : 5}
        />
        {texts.messageCountText && (
          <p
            className={classes(
              gift.message.length > messageMax
                ? "text-red-700"
                : "text-slate-500",
              "mt-1 text-right text-xs",
            )}
          >
            {format(texts.messageCountText, {
              count: String(gift.message.length),
              max: String(messageMax),
            })}
          </p>
        )}
      </div>
      <Choice
        name="giftLocale"
        legend={texts.localeText}
        options={LANGUAGES.map(({ locale: value, name }) => ({
          value,
          label: name,
        }))}
        value={gift.locale}
        setValue={(value) => update({ locale: value })}
      />
      {gift.delivery === "email" && (
        <Choice
          name="when"
          legend={texts.whenText}
          options={[
            { value: "now", label: texts.nowText },
            { value: "later", label: texts.laterText },
          ]}
          value={gift.sendNow ? "now" : "later"}
          setValue={(when) => update({ sendNow: when === "now" })}
        />
      )}
      {!sendNow && (
        <div className="flex flex-wrap gap-4">
          <div>
            <label
              htmlFor="sendDate"
              className="block text-sm leading-6 font-medium text-slate-900"
            >
              {gift.delivery === "call" ? texts.whenText : texts.dateText}
            </label>
            <input
              id="sendDate"
              type="date"
              value={gift.sendDate}
              min={
                // A call can't be for today once the evening has come
                gift.delivery === "call" &&
                estonianNow().hour >= limits.callTodayUntilHour
                  ? daysAfter(estonianNow().date, 1)
                  : estonianNow().date
              }
              max={daysAfter(estonianNow().date, scheduleDays - 1)}
              onChange={(event) => update({ sendDate: event.target.value })}
              className="mt-2 block rounded-md border-0 py-1.5 text-slate-900 shadow-xs ring-1 ring-slate-400 ring-inset focus:ring-2 focus:ring-primary-600 focus:ring-inset sm:text-sm sm:leading-6"
            />
          </div>
          {gift.delivery === "email" && (
            <div>
              <label
                htmlFor="sendHour"
                className="block text-sm leading-6 font-medium text-slate-900"
              >
                {texts.hourText}
              </label>
              <select
                id="sendHour"
                value={gift.sendHour}
                onChange={(event) =>
                  update({ sendHour: Number(event.target.value) })
                }
                className="mt-2 block rounded-md border-0 py-1.5 pr-10 text-slate-900 shadow-xs ring-1 ring-slate-400 ring-inset focus:ring-2 focus:ring-primary-600 focus:ring-inset sm:text-sm sm:leading-6"
              >
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>
                    {`${String(hour).padStart(2, "0")}:00`}
                  </option>
                ))}
              </select>
            </div>
          )}
          {!whenValid && texts.dateErrorText && (
            <p role="alert" className="basis-full text-sm text-red-700">
              {texts.dateErrorText}
            </p>
          )}
        </div>
      )}
      {gift.delivery === "email" && options && (
        <PaperPicker
          legend={texts.wrapperText}
          papers={options.wrappers}
          chosen={gift.wrapper}
          choose={(wrapper) => update({ wrapper })}
          locale={locale}
        />
      )}
    </>
  );

  const pill =
    "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-slate-400 bg-white px-3 py-1 text-[13px] font-semibold text-primary-700 hover:bg-primary-50";

  const donationStep = (
    <>
      <AmountChooser
        amount={donation.amount}
        setAmount={(amount) =>
          setDonation((current) => ({ ...current, amount }))
        }
        amountText={section.amountText}
        amountOptions={amountOptions}
        otherAmountText={section.otherAmountText}
        otherAmountOptionText={section.otherAmountOptionText}
        currency={global.currency}
        setValidity={setValidity}
      />
      {donation.amount < minimum && texts.minimumAmountText && (
        <p role="alert" className="-mt-2 text-sm text-red-700">
          {format(texts.minimumAmountText, {
            amount: withCurrency(minimum, global.currency, locale),
          })}
        </p>
      )}
      {gift.delivery === "email" && (
        <div className="flex flex-col gap-2">
          <Choice
            name="chooser"
            legend={texts.chooserText}
            options={[
              { value: "donor", label: texts.donorChoosesText },
              { value: "recipient", label: texts.recipientChoosesText },
            ]}
            value={gift.chooser}
            setValue={(value) => update({ chooser: value })}
          />
          {gift.chooser === "recipient" && (
            <p className="text-sm text-slate-600">
              {format(
                (ownFallback
                  ? texts.ownSplitDescription
                  : texts.recipientChoosesDescription) ?? "",
                { days: String(chooseDays) },
              )}
            </p>
          )}
        </div>
      )}
      {donorSplit ? (
        <CauseChooser
          causes={causes}
          supportOrganization={supportOrganization}
          proportions={donation.proportions}
          setProportions={(proportions) =>
            setDonation((current) => ({ ...current, proportions }))
          }
          amount={donation.amount}
          money={(euros) => money(Math.round(euros * 100))}
          texts={causeChooserTexts(section, global)}
          locale={locale}
          tracked={false}
        />
      ) : null}
      {/* Where it goes if they don't choose: the site's split, until the
          donor changes it, and back to it. */}
      {chooser === "recipient" && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              ownFallback ? setOwnFallback(false) : changeFallback()
            }
            className={pill}
          >
            {!ownFallback && (
              <PencilIcon className="h-3.5 w-3.5" aria-hidden={true} />
            )}
            {ownFallback ? texts.recommendedSplitText : texts.changeSplitText}
          </button>
        </div>
      )}
    </>
  );

  const detailsStep = (
    <>
      <NameInput
        firstNameText={section.firstNameText}
        lastNameText={section.lastNameText}
        firstName={donation.firstName}
        lastName={donation.lastName}
        setFirstName={(firstName) =>
          setDonation((current) => ({ ...current, firstName }))
        }
        setLastName={(lastName) =>
          setDonation((current) => ({ ...current, lastName }))
        }
        setValidity={setValidity}
        requiredFieldText={section.requiredFieldText}
        sideBySide={true}
        autoFocus={false}
      />
      <EmailInput
        emailText={section.emailText}
        email={donation.email}
        setEmail={(email) => setDonation((current) => ({ ...current, email }))}
        setValidity={setValidity}
        requiredFieldText={section.requiredFieldText}
        invalidText={section.emailErrorText}
      />
      <IdCodeInput
        idCodeText={section.idCodeText}
        idCodeDescription={section.idCodeDescription}
        idCode={donation.idCode}
        setIdCode={(idCode) =>
          setDonation((current) => ({ ...current, idCode }))
        }
        setValidity={setValidity}
        invalidText={section.idCodeErrorText}
      />
      <CompanyInput
        donateAsCompanyText={section.donateAsCompanyText}
        companyDonation={donation.companyDonation}
        setCompanyDonation={(companyDonation) =>
          setDonation((current) => ({ ...current, companyDonation }))
        }
        companyNameText={section.companyNameText}
        companyName={donation.companyName}
        setCompanyName={(companyName) =>
          setDonation((current) => ({ ...current, companyName }))
        }
        companyCodeText={section.companyCodeText}
        companyCode={donation.companyCode}
        setCompanyCode={(companyCode) =>
          setDonation((current) => ({ ...current, companyCode }))
        }
        setValidity={setValidity}
        requiredFieldText={section.requiredFieldText}
      />
      <div className="mt-2 flex flex-col gap-5 border-t border-slate-200 pt-6">
        <PaymentMethodChooser
          paymentMethod={donation.paymentMethod}
          setPaymentMethod={(paymentMethod) =>
            setDonation((current) => ({ ...current, paymentMethod }))
          }
          label={section.paymentMethodText}
          paymentInitiationText={section.paymentInitiationText}
          cardPaymentsText={section.cardPaymentsText}
        />
        {section.newsletterText && (
          <CheckboxInput
            name="newsletter"
            label={section.newsletterText}
            description={section.newsletterDescriptionText}
            value={donation.newsletter}
            setValue={(newsletter) =>
              setDonation((current) => ({ ...current, newsletter }))
            }
          />
        )}
        <CheckboxInput
          name="terms"
          label={section.termsText}
          value={donation.acceptTerms}
          setValue={(acceptTerms) =>
            setDonation((current) => ({ ...current, acceptTerms }))
          }
        />
      </div>
    </>
  );

  const total = money(amountCents);
  const next = (
    <>
      <Button
        type="primary"
        size="lg"
        buttonType="submit"
        form={formId}
        disabled={!stageValidity[stage] || submitting}
        className="mt-2"
      >
        {stage < 2
          ? section.nextButtonText
          : `${section.donateButtonText ?? ""} ${total}`}
      </Button>
      {!stageValidity[stage] &&
        stillNeeded.length > 0 &&
        section.stillNeededText && (
          <p className="-mt-2 text-center text-sm text-slate-500">
            {format(section.stillNeededText, {
              items: stillNeeded.join(", "),
            })}
          </p>
        )}
      {stage === 1 &&
        donorSplit &&
        donation.proportions.chosenKeys().length === 0 &&
        section.chooseCauseText && (
          <p className="-mt-2 text-center text-sm text-slate-500">
            {section.chooseCauseText}
          </p>
        )}
    </>
  );

  const preview = (fit: boolean) => (
    <GiftPreview
      fit={fit}
      texts={texts}
      recipientTexts={recipientTexts}
      locale={locale}
      request={previewRequest}
      values={previewValues}
      wrapper={gift.wrapper}
      page={previewPage}
      pageChoice={
        previewPage && (
          <GiftChoice
            // The causes, their ids and the picker's state are the
            // language's: another language's is a picker of its own.
            key={gift.locale}
            gift={previewPage}
            token={null}
            section={recipientSection}
            texts={recipientTexts}
            global={global}
            money={recipientMoney}
          />
        )
      }
      call={call}
      money={recipientMoney}
    />
  );

  return (
    <div className="grid w-full max-w-lg gap-8 lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
      <div ref={formRef} className="flex scroll-mt-24 flex-col gap-6 lg:py-16">
        {stage > 0 && back}
        <div className="flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4">
            <h1 className="text-2xl font-bold tracking-tight text-primary-700 sm:text-3xl">
              {section.title}
            </h1>
            {/* On a narrow screen, where the preview isn't beside the form */}
            <button
              type="button"
              onClick={() => {
                track("gift-preview:opened");
                setPreviewOpen(true);
              }}
              aria-label={texts.previewTitle ? undefined : ui.emailPreview}
              className="mt-0.5 inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-semibold text-primary-700 ring-1 ring-slate-300 hover:bg-primary-50 lg:hidden"
            >
              <EyeIcon className="size-4" aria-hidden={true} />
              {texts.previewTitle}
            </button>
          </div>
          <GiftSteps
            titles={stepTitles}
            current={stage}
            goTo={toStep}
            label={ui.giftSteps}
          />
          {unconfirmed && (
            <PaymentPendingNotice text={section.paymentPendingText} />
          )}
        </div>
        <form
          ref={fieldsRef}
          id={formId}
          tabIndex={-1}
          aria-label={stepTitles[stage] ?? undefined}
          className="flex flex-col gap-5 outline-none"
          onSubmit={(event) => {
            event.preventDefault();
            if (!stageValidity[stage]) return;
            if (stage < 2) toStep(stage + 1);
            else donate();
          }}
        >
          {stage === 0 && giftStep}
          {stage === 1 && donationStep}
          {stage === 2 && detailsStep}
          {next}
          {stage === 2 &&
            (section.paymentProviderText ||
              section.paymentProviderLogo?.file) && (
              <div className="flex flex-wrap items-center justify-center gap-2 text-center">
                {section.paymentProviderText && (
                  <p className="text-sm text-slate-500">
                    {section.paymentProviderText}
                  </p>
                )}
                {section.paymentProviderLogo?.file && (
                  <TintedImage
                    data={section.paymentProviderLogo}
                    className="h-4 bg-slate-400"
                  />
                )}
              </div>
            )}
        </form>
      </div>
      {/* Beside the form on wide screens, keeping in view as it scrolls */}
      {wide && (
        <div className="hidden lg:block lg:border-l lg:border-slate-300 lg:py-16 lg:pl-12">
          <div className="lg:sticky lg:top-24">{preview(false)}</div>
        </div>
      )}
      {/* On narrow ones, in a dialog that the button by the title opens */}
      {!wide && (
        <Dialog
          open={previewOpen}
          onClose={setPreviewOpen}
          className="relative z-50"
          aria-label={texts.previewTitle ?? ui.emailPreview}
        >
          <DialogBackdrop
            transition
            className="fixed inset-0 bg-slate-900/40 transition-opacity duration-300 ease-out data-closed:opacity-0 data-leave:duration-200 data-leave:ease-in"
          />
          {/* No taller than the screen, its preview shrinking, so that
              Close is always on it */}
          <div className="fixed inset-0 flex items-end justify-center p-4 sm:items-center">
            <DialogPanel
              transition
              className="flex max-h-full w-full max-w-lg flex-col gap-5 rounded-lg bg-white p-4 shadow-xl transition-all duration-300 ease-out data-closed:translate-y-4 data-closed:opacity-0 data-leave:duration-200 data-leave:ease-in sm:p-6"
            >
              {preview(true)}
              <Button
                type="secondary"
                size="md"
                buttonType="button"
                className="w-full shrink-0"
                onClick={() => setPreviewOpen(false)}
                text={global.closeText ?? ui.close}
              />
            </DialogPanel>
          </div>
        </Dialog>
      )}
      <Modal
        open={modalOpen}
        data={modalData}
        setOpen={setModalOpen}
        closeText={global.closeText ?? ""}
      />
    </div>
  );
}
