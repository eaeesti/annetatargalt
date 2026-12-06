"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import GiftPage, { formatNodes } from "./GiftPage";
import { getStrapiURL, readStrapiJson } from "@/utils/strapi";
import { classes } from "@/utils/react";
import { uiText } from "@/utils/ui-text";
import type { GiftView } from "@/utils/gift";
import type { Locale } from "@/utils/locale";
import type { StrapiGiftForm } from "@/types/generated/strapi";

/** How long the form waits for a change to settle before asking again. */
const DEBOUNCE_MS = 300;

/**
 * What the backend builds the email from: the form's gift, without what's
 * typed into it, which the preview puts in itself (PreviewValues).
 */
export interface PreviewRequest {
  gift: Record<string, unknown>;
  /** The split, for an email that shows it: the amount has its place marked */
  amounts: { organizationInternalId: string; amount: number }[];
}

/** What's typed, for the places the backend marked in the email. */
export interface PreviewValues {
  recipientName: string;
  senderName: string;
  message: string;
  /** With its currency */
  amount: string;
}

/** A place for a name not typed yet: a grey box, as the page has. */
const SKELETON =
  "display: inline-block; width: 4.5em; height: 0.8em; border-radius: 4px; background: #e2e8f0; vertical-align: middle;";

/**
 * Puts what's typed in its places in the email, at once: a grey box for a
 * name not typed yet, and no message box without a message.
 */
function fillIn(document: Document, values: PreviewValues) {
  for (const [field, value] of Object.entries(values)) {
    const places = document.querySelectorAll<HTMLElement>(
      `[data-preview="${field}"]`,
    );
    for (const place of places) {
      place.textContent = value;
      if (field === "message") {
        place.style.cssText = "white-space: pre-line;";
        const box = place.closest("table");
        if (box) box.style.display = value ? "" : "none";
      } else {
        place.style.cssText = value ? "" : SKELETON;
      }
    }
  }
}

/**
 * The gift's email as the backend would send it, asked for again a moment
 * after the form changes how it looks. The one shown stays until the next
 * one comes.
 */
function useEmailPreview(request: PreviewRequest | null): string | null {
  const [html, setHtml] = useState<string | null>(null);
  const body = request ? JSON.stringify(request) : null;
  useEffect(() => {
    if (!body) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(getStrapiURL("/api/gift/preview"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await readStrapiJson<{ html?: string }>(response);
        if (typeof data.html === "string") setHtml(data.html);
      } catch {
        // Aborted for a newer one, or offline: the last one stays.
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body]);
  return html;
}

interface GiftPreviewProps {
  /** In the page's language, for the donor */
  texts: StrapiGiftForm;
  /** In the recipient's, for what they get */
  recipientTexts: StrapiGiftForm;
  locale: Locale;
  /** The email's, for a gift sent by email; null for a call */
  request: PreviewRequest | null;
  values: PreviewValues;
  /** The page the gift opens on, when it's the recipient's to choose */
  page: GiftView | null;
  /** On that page, once it's opened: the recipient's choice */
  pageChoice: React.ReactNode;
  /** What we'll say on the phone, for a call: its values for the CMS text */
  call: Record<string, React.ReactNode> | null;
  money: (cents: number) => string;
}

/**
 * What the recipient will get, as the donor fills in the form: the email,
 * the page it opens on when they choose where it goes, or, for a call, what
 * we'll say.
 */
export default function GiftPreview({
  texts,
  recipientTexts,
  locale,
  request,
  values,
  page,
  pageChoice,
  call,
  money,
}: GiftPreviewProps) {
  const [tab, setTab] = useState<"email" | "page">("email");
  const html = useEmailPreview(request);
  const shown = page ? tab : "email";

  // The frame is our own HTML, in which nothing runs: the page can reach
  // into it to fill in what's typed.
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(values);
  const fill = useCallback(() => {
    const document = frame.current?.contentDocument;
    if (document) fillIn(document, latest.current);
  }, []);
  useEffect(() => {
    latest.current = values;
    fill();
  }, [values, fill]);

  if (call) {
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-slate-900">
          {texts.previewTitle}
        </h2>
        {texts.callPreviewIntro && (
          <p className="text-sm text-slate-600">
            {formatNodes(texts.callPreviewIntro, call)}
          </p>
        )}
        <p className="rounded-xl bg-slate-50 p-5 break-words whitespace-pre-line text-slate-700 ring-1 ring-slate-200">
          {formatNodes(recipientTexts.callPreviewText, call)}
        </p>
      </div>
    );
  }

  const tabButton = (id: "email" | "page", label: string | null) => (
    <button
      type="button"
      role="tab"
      aria-selected={shown === id}
      onClick={() => setTab(id)}
      className={classes(
        shown === id
          ? "bg-white text-primary-700 shadow-xs"
          : "text-slate-600 hover:text-slate-900",
        "cursor-pointer rounded-md px-3 py-1 text-sm font-semibold",
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">
          {texts.previewTitle}
        </h2>
        {page && (
          <div
            role="tablist"
            className="flex gap-1 rounded-lg bg-slate-100 p-1"
          >
            {tabButton("email", texts.previewEmailText)}
            {tabButton("page", texts.previewPageText)}
          </div>
        )}
      </div>
      {shown === "email" ? (
        <iframe
          ref={frame}
          title={uiText(locale).emailPreview}
          srcDoc={html ?? ""}
          onLoad={fill}
          // Nothing in it runs; the page may reach in, to fill it in.
          sandbox="allow-same-origin"
          className="h-[70vh] w-full rounded-xl bg-slate-100 ring-1 ring-slate-200"
        />
      ) : (
        page && (
          <div className="h-[70vh] overflow-y-auto rounded-xl bg-white p-6 ring-1 ring-slate-200">
            <GiftPage
              gift={page}
              texts={recipientTexts}
              money={money}
              preview={true}
            >
              {pageChoice}
            </GiftPage>
          </div>
        )
      )}
    </div>
  );
}
