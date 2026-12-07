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

/** The email as the backend makes it, and every paper's box for it. */
interface EmailPreview {
  html: string;
  /** By paper: what goes in the place marked "box" */
  boxes: Record<string, string>;
}

/**
 * Puts the paper's box in the email, unless it's there already: at once,
 * as the papers' pictures are loaded before (preloadPictures).
 */
function wrapIn(
  document: Document,
  boxes: Record<string, string>,
  paper: string,
) {
  const place = document.querySelector<HTMLElement>('[data-preview="box"]');
  const box = boxes[paper];
  if (!place || !box || place.dataset.paper === paper) return;
  place.innerHTML = box;
  place.dataset.paper = paper;
}

/**
 * Has the browser load every paper's pictures, the bow's strips, so that
 * switching to one shows it whole at once: they're kept for good, under
 * the same addresses as the email's.
 */
function preloadPictures(boxes: Record<string, string>) {
  const template = document.createElement("template");
  // Not loaded in a template: only the Images below load them
  template.innerHTML = Object.values(boxes).join("");
  for (const picture of template.content.querySelectorAll("img")) {
    if (preloaded.has(picture.src)) continue;
    preloaded.add(picture.src);
    new Image().src = picture.src;
  }
}

/** The pictures asked for already, in this tab. */
const preloaded = new Set<string>();

/**
 * The gift's email as the backend would send it, asked for again a moment
 * after the form changes how it looks. The one shown stays until the next
 * one comes.
 */
function useEmailPreview(
  request: PreviewRequest | null,
  wrapper: string,
): EmailPreview | null {
  const [preview, setPreview] = useState<EmailPreview | null>(null);
  // Every paper's box comes with the first email, and stays: none from a
  // backend from before them, while a deploy goes out
  const boxed = Boolean(preview && Object.keys(preview.boxes).length > 0);
  const boxless = preview !== null && !boxed;
  // Asked again for only when what it's made of changes: not the paper,
  // which the boxes switch, unless there are none
  const body = request
    ? JSON.stringify(boxless ? { ...request, wrapper } : request)
    : null;
  const latest = useRef({ request, wrapper, boxed });
  useEffect(() => {
    latest.current = { request, wrapper, boxed };
  });
  useEffect(() => {
    const { request: asked, wrapper: paper, boxed: has } = latest.current;
    if (!body || !asked) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(getStrapiURL("/api/gift/preview"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...asked,
            gift: { ...asked.gift, wrapper: paper },
            boxes: !has,
          }),
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await readStrapiJson<Partial<EmailPreview>>(response);
        const { html, boxes } = data;
        if (typeof html === "string") {
          setPreview((before) => ({
            html,
            boxes: boxes ?? before?.boxes ?? {},
          }));
        }
      } catch {
        // Aborted for a newer one, or offline: the last one stays.
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body]);
  return preview;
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
  /** The paper's id: switched in the email without asking again */
  wrapper: string;
  /** The page the gift opens on, when it's the recipient's to choose */
  page: GiftView | null;
  /** On that page, once it's opened: the recipient's choice */
  pageChoice: React.ReactNode;
  /** What we'll say on the phone, for a call: its values for the CMS text */
  call: Record<string, React.ReactNode> | null;
  money: (cents: number) => string;
  /** In a dialog: the frames shrink to keep it on the screen */
  fit?: boolean;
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
  wrapper,
  page,
  pageChoice,
  call,
  money,
  fit = false,
}: GiftPreviewProps) {
  const [tab, setTab] = useState<"email" | "page">("email");
  const email = useEmailPreview(request, wrapper);
  const html = email?.html ?? null;
  const boxes = email?.boxes;
  const shown = page ? tab : "email";

  // The frame is our own HTML, in which nothing runs: the page can reach
  // into it to fill in what's typed.
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef({ values, wrapper, boxes });
  const fill = useCallback(() => {
    const document = frame.current?.contentDocument;
    if (!document) return;
    const current = latest.current;
    fillIn(document, current.values);
    if (current.boxes) wrapIn(document, current.boxes, current.wrapper);
  }, []);
  useEffect(() => {
    latest.current = { values, wrapper, boxes };
    fill();
  }, [values, wrapper, boxes, fill]);
  // Every paper's pictures, once the email has come
  useEffect(() => {
    if (boxes) preloadPictures(boxes);
  }, [boxes]);

  if (call) {
    return (
      <div className={classes("flex flex-col gap-3", fit && "min-h-0")}>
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
    <div className={classes("flex flex-col gap-3", fit && "min-h-0")}>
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
          className={classes(
            "h-[70vh] w-full rounded-xl bg-slate-100 ring-1 ring-slate-200",
            fit && "min-h-0",
          )}
        />
      ) : (
        page && (
          <div
            className={classes(
              "h-[70vh] overflow-y-auto rounded-xl bg-white p-6 ring-1 ring-slate-200",
              fit && "min-h-0",
            )}
          >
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
