"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Button from "../Button";
import Markdown from "../Markdown";
import Confetti from "./Confetti";
import GiftBox, { POP_MS, SHAKE_MS } from "./GiftBox";
import type { GiftView } from "@/utils/gift";
import { track } from "@/utils/analytics";
import type { StrapiGiftForm } from "@/types/generated/strapi";

/** In a preview, a place for what's not typed yet. */
export function Skeleton() {
  return (
    <span
      aria-hidden={true}
      className="inline-block h-[0.8em] w-[4.5em] rounded bg-slate-200 align-middle"
    />
  );
}

/**
 * A CMS text with its <%= %> fields filled in with elements, as a skeleton
 * for a name not typed yet.
 */
export function formatNodes(
  template: string | null | undefined,
  values: Record<string, React.ReactNode>,
): React.ReactNode {
  return (template ?? "").split(/(<%= \w+ %>)/).map((part, i) => {
    const field = /^<%= (\w+) %>$/.exec(part)?.[1];
    return field !== undefined && field in values ? (
      <Fragment key={i}>{values[field]}</Fragment>
    ) : (
      part
    );
  });
}

interface GiftPageProps {
  gift: GiftView;
  texts: StrapiGiftForm;
  /** An amount in cents, with its currency */
  money: (cents: number) => string;
  /** Where it goes: the picker while it's theirs to choose, or the split */
  children?: React.ReactNode;
  /** In the form's preview: smaller, without the call to give, and with
   * skeletons for the names not typed yet */
  preview?: boolean;
}

/**
 * A gift as its recipient sees it: wrapped, until they open it, when it
 * shakes and pops in confetti, and then who it's from, how much, the
 * donor's message, and where it goes.
 */
export default function GiftPage({
  gift,
  texts,
  money,
  children,
  preview = false,
}: GiftPageProps) {
  const [opened, setOpened] = useState(false);
  const [unwrapped, setUnwrapped] = useState(false);
  // The opened gift's title takes the focus the button had, which goes
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (unwrapped && !preview) titleRef.current?.focus();
  }, [unwrapped, preview]);
  // Where the confetti bursts from, once the box pops: its middle.
  const [burst, setBurst] = useState<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!opened) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shake = still ? 0 : SHAKE_MS;
    const pop = setTimeout(() => {
      const rect = box.current?.getBoundingClientRect();
      if (rect && !still) {
        setBurst({
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        });
      }
    }, shake);
    const open = setTimeout(() => setUnwrapped(true), shake + POP_MS);
    return () => {
      clearTimeout(pop);
      clearTimeout(open);
    };
  }, [opened]);
  // Over both the box and the card that takes its place
  const confetti = burst && (
    <Confetti
      from={burst}
      colours={[
        gift.wrapper.paper,
        gift.wrapper.ribbon,
        ...Object.values(gift.wrapper.inks),
        "#fbbf24",
      ]}
    />
  );

  const values = {
    name: gift.recipientName || <Skeleton />,
    donor: gift.senderName || <Skeleton />,
    amount: money(gift.amount),
  };
  // The page's own title, but not in the form's preview, under the form's
  const Heading = preview ? "h2" : "h1";
  const heading = (
    <Heading
      ref={titleRef}
      tabIndex={-1}
      className="text-2xl font-bold tracking-tight break-words text-primary-700 outline-none sm:text-3xl"
    >
      {formatNodes(texts.openHeading, values)}
    </Heading>
  );

  if (!unwrapped) {
    return (
      <>
        <div className="flex flex-col items-center gap-6 text-center">
          {heading}
          {texts.openFromText && (
            <p className="-mt-3 text-slate-600">
              {formatNodes(texts.openFromText, values)}
            </p>
          )}
          <div ref={box} className="w-full max-w-md">
            <GiftBox wrapper={gift.wrapper} opened={opened} />
          </div>
          <Button
            type="primary"
            size={preview ? "md" : "lg"}
            buttonType="button"
            onClick={() => {
              if (!preview) track("gift:opened", { chooser: gift.chooser });
              setOpened(true);
            }}
            disabled={opened}
            text={texts.openButtonText}
          />
        </div>
        {confetti}
      </>
    );
  }

  return (
    <>
      <div className="flex animate-fade-in flex-col gap-6">
        {heading}
        {texts.openAmountText && (
          <p className="text-lg text-slate-700">
            {formatNodes(texts.openAmountText, values)}
          </p>
        )}
        {gift.message && (
          <figure className="rounded-2xl bg-slate-50 px-7 pt-3 pb-6">
            <span
              aria-hidden={true}
              className="block h-10 font-serif text-6xl leading-[3.5rem] text-slate-300"
            >
              &ldquo;
            </span>
            <blockquote className="text-lg break-words whitespace-pre-line text-slate-800">
              {gift.message}
            </blockquote>
            <figcaption className="mt-3 text-sm text-slate-500">
              {values.donor}
            </figcaption>
          </figure>
        )}
        {children}
        {!preview && texts.ctaText && (
          <Markdown className="prose mt-4 prose-primary">
            {texts.ctaText}
          </Markdown>
        )}
      </div>
      {confetti}
    </>
  );
}

interface GiftSplitProps {
  title: string | null;
  split: GiftView["split"];
  money: (cents: number) => string;
  /** Its title takes the focus, as when it's just been chosen */
  focus?: boolean;
}

/** Where a gift goes, under a title. */
export function GiftSplit({ title, split, money, focus }: GiftSplitProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) titleRef.current?.focus();
  }, [focus]);
  return (
    <div className="flex flex-col gap-2">
      {title && (
        <h3
          ref={titleRef}
          tabIndex={-1}
          className="font-semibold text-slate-900 outline-none"
        >
          {title}
        </h3>
      )}
      <ul className="divide-y divide-slate-200 border-y border-slate-200">
        {split.map(({ organizationInternalId, title: name, amount }) => (
          <li
            key={organizationInternalId}
            className="flex justify-between gap-4 py-2 text-slate-700"
          >
            <span>{name}</span>
            <span className="font-semibold whitespace-nowrap text-primary-700">
              {money(amount)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
