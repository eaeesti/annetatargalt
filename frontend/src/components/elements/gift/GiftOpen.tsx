"use client";

import { useState } from "react";
import useSWR from "swr";
import Button from "../Button";
import CauseChooser, {
  activeCauses,
  causeChooserTexts,
} from "../forms/CauseChooser";
import GiftPage, { GiftSplit, Skeleton, formatNodes } from "./GiftPage";
import GiftSkeleton from "./GiftSkeleton";
import Proportions from "@/utils/proportions";
import { splitChoices } from "@/utils/donation-amounts";
import { formatAmount, withCurrency } from "@/utils/money";
import { getStrapiURL, readStrapiJson } from "@/utils/strapi";
import { giftDay, type GiftView } from "@/utils/gift";
import { localeOf } from "@/utils/locale";
import { track } from "@/utils/analytics";
import type {
  StrapiDonationSection,
  StrapiGiftForm,
  StrapiGlobal,
} from "@/types/generated/strapi";

interface GiftOpenProps {
  token: string;
  section: StrapiDonationSection;
  texts: StrapiGiftForm;
  global: StrapiGlobal;
}

/** Whether a request failed because there's no such gift (see post). */
function isNotFound(error: unknown): boolean {
  return error instanceof Error && error.message === "404";
}

/**
 * Whether a request failed because the gift's page was deleted, a while
 * after the gift was done with (see post).
 */
function isGone(error: unknown): boolean {
  return error instanceof Error && error.message === "410";
}

/**
 * Asks the backend for a gift, with its token in the body. Throws its
 * answer's status when it isn't a gift.
 */
async function post(path: string, body: Record<string, unknown>) {
  const response = await fetch(getStrapiURL(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(String(response.status));
  return readStrapiJson<{ gift?: GiftView }>(response);
}

/**
 * The page a gift's link opens, with its token: the gift, wrapped, and once
 * it's opened, the choice of where it goes while that's the recipient's.
 */
export default function GiftOpen({
  token,
  section,
  texts,
  global,
}: GiftOpenProps) {
  const { data, error, mutate } = useSWR(
    ["gift", token],
    () => post("/api/gift/open", { token }),
    {
      // The gift as it was opened stays: a check that fails behind it, as
      // offline, doesn't take it away.
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      // No gift for the link stays so; anything else may pass, and is
      // tried again a few times, a while apart.
      onErrorRetry: (failure, _key, _config, revalidate, { retryCount }) => {
        if (isNotFound(failure) || isGone(failure) || retryCount >= 4) return;
        setTimeout(
          () => void revalidate({ retryCount }),
          2000 * 2 ** retryCount,
        );
      },
    },
  );
  const gift = data?.gift;
  // Where it goes, once the recipient has just chosen it: in focus.
  const [chosenNow, setChosenNow] = useState(false);

  const locale = localeOf(global);
  const money = (cents: number) =>
    withCurrency(formatAmount(cents / 100, locale), global.currency, locale);

  if (!gift) {
    if (isGone(error)) {
      return (
        <p className="text-center text-lg text-slate-700">
          {texts.goneText ?? texts.invalidLinkText}
        </p>
      );
    }
    if (data || isNotFound(error)) {
      return (
        <p className="text-center text-lg text-slate-700">
          {texts.invalidLinkText}
        </p>
      );
    }
    if (error) {
      return (
        <p role="alert" className="text-center text-lg text-slate-700">
          {global.errorText}
        </p>
      );
    }
    return <GiftSkeleton texts={texts} />;
  }

  return (
    <GiftPage gift={gift} texts={texts} money={money}>
      {gift.choosing ? (
        <GiftChoice
          gift={gift}
          token={token}
          section={section}
          texts={texts}
          global={global}
          money={money}
          onChosen={(chosen) => {
            setChosenNow(true);
            void mutate({ gift: chosen }, { revalidate: false });
          }}
          onStale={() => void mutate()}
        />
      ) : (
        <GiftSplit
          title={
            gift.chosenBy === "recipient"
              ? texts.chosenTitle
              : texts.settledTitle
          }
          split={gift.split}
          money={money}
          focus={chosenNow}
        />
      )}
    </GiftPage>
  );
}

interface GiftChoiceProps {
  gift: GiftView;
  /** The gift's link's; none in the form's preview, where nothing is sent */
  token: string | null;
  section: StrapiDonationSection;
  texts: StrapiGiftForm;
  global: StrapiGlobal;
  money: (cents: number) => string;
  onChosen?: (gift: GiftView) => void;
  /** When the choice is refused: it can't be made any more */
  onStale?: () => void;
}

/** The recipient's choice of where the gift goes, as the donation form's. */
export function GiftChoice({
  gift,
  token,
  section,
  texts,
  global,
  money,
  onChosen,
  onStale,
}: GiftChoiceProps) {
  const locale = localeOf(global);
  const causes = activeCauses(section);
  const supportOrganization = global.tipOrganizationInternalId;
  const choices = splitChoices(causes, supportOrganization);
  const [proportions, setProportions] = useState(() =>
    Proportions.fromStrapiDataNoneChosen(choices.data),
  );
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const amount = gift.amount / 100;

  const choose = async () => {
    if (!token) return;
    setSending(true);
    setFailed(false);
    const amounts = proportions
      .calculateAmounts(amount, choices)
      .map(({ organizationInternalId, amount: share }) => ({
        organizationInternalId,
        amount: Math.round(share * 100),
      }));
    try {
      const result = await post("/api/gift/choose", { token, amounts });
      if (!result.gift) throw new Error("No gift");
      track("gift:chosen", {
        causes: proportions.chosenKeys().length,
      });
      onChosen?.(result.gift);
    } catch {
      setFailed(true);
      // As it is now: its time ran out, it was chosen in another tab, or
      // the choice went through and only the answer to it failed
      onStale?.();
    } finally {
      setSending(false);
    }
  };

  return (
    // The choice, under the gift's own title, and under it, until when it
    // can be made and where the gift goes if it isn't.
    <div className="flex flex-col gap-5">
      <CauseChooser
        causes={causes}
        supportOrganization={supportOrganization}
        proportions={proportions}
        setProportions={setProportions}
        amount={amount}
        money={(euros) => money(Math.round(euros * 100))}
        texts={{
          ...causeChooserTexts(section, global),
          legend: texts.chooseTitle,
        }}
        locale={locale}
        tracked={false}
      />
      <Button
        type="primary"
        size="lg"
        buttonType="button"
        text={texts.chooseButtonText}
        disabled={sending || proportions.chosenKeys().length === 0}
        onClick={choose}
      />
      {failed && (
        <p className="text-center text-sm text-red-700">{global.errorText}</p>
      )}
      {texts.chooseText && (
        <p className="text-sm text-slate-500">
          {formatNodes(texts.chooseText, {
            date: gift.chooseBy ? (
              giftDay(new Date(gift.chooseBy), locale)
            ) : (
              <Skeleton />
            ),
            split: gift.split
              .map(({ title, amount: share }) => `${title} ${money(share)}`)
              .join(", "),
          })}
        </p>
      )}
    </div>
  );
}
