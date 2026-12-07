import Button from "../elements/Button";
import Markdown from "../elements/Markdown";
import { findGiftFormSection } from "@/utils/cms";
import { giftSettings } from "@/utils/gift";
import { localeOf, type Locale } from "@/utils/locale";
import { getStrapiURL, readStrapiJson } from "@/utils/strapi";
import { uiText } from "@/utils/ui-text";
import type {
  StrapiGiftShowcaseSection,
  StrapiGlobal,
} from "@/types/generated/strapi";

interface GiftShowcaseSectionProps extends StrapiGiftShowcaseSection {
  global: StrapiGlobal;
}

/** HTML's own characters, as text in it. */
function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"]/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character] ??
      character,
  );
}

/**
 * A gift's email as the backend makes it for the gift form's preview: in
 * the paper the form starts with, for a recipient who chooses where it
 * goes. Its heading and paragraphs, which name who it's for and from, are
 * the ones given instead: as the backend's utils/gift-email lays them out,
 * the paragraphs being those right under the heading. Null when the
 * backend can't say.
 */
async function giftEmail(
  locale: Locale,
  heading: string,
  text: string,
): Promise<string | null> {
  try {
    const response = await fetch(getStrapiURL("/api/gift/preview"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gift: { locale, chooser: "recipient" },
        amounts: [],
      }),
    });
    if (!response.ok) return null;
    const { html } = await readStrapiJson<{ html?: unknown }>(response);
    if (typeof html !== "string") return null;
    const paragraphs = text
      .split(/\n\s*\n/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean)
      .map(
        (paragraph) =>
          `<p style="margin: 0 0 16px;">${escapeHtml(paragraph)}</p>`,
      )
      .join("\n");
    return html.replace(
      /(<h1[^>]*>)[\s\S]*?<\/h1>(\s*<p style="margin: 0 0 16px;">[\s\S]*?<\/p>)*/,
      (_, opening: string) =>
        `${opening}${escapeHtml(heading)}</h1>\n${paragraphs}`,
    );
  } catch (error) {
    console.error(`The gift's email couldn't be made: ${error}`);
    return null;
  }
}

/**
 * The gift form shown off: beside a text, a phone with the email a gift's
 * recipient gets, in words of its own that name no one. Only a picture of
 * it: nothing in the phone can be used. Nothing where the page's language
 * has no gift form, as the form wouldn't take one.
 */
export default async function GiftShowcaseSection({
  title,
  description,
  buttons,
  emailHeading,
  emailText,
  global,
}: GiftShowcaseSectionProps) {
  const locale = localeOf(global);
  const form = await findGiftFormSection(locale);
  if (!form?.gift || !giftSettings(global)) return null;
  const email = await giftEmail(locale, emailHeading ?? "", emailText ?? "");
  if (!email) return null;

  return (
    <section className="bg-white px-4 pt-16 pb-24 sm:pt-24 sm:pb-32 lg:px-8 lg:pb-40">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-12 rounded-4xl bg-slate-100 px-6 py-12 sm:px-12 lg:flex-row lg:gap-16 lg:px-16 lg:py-0">
        <div className="flex flex-1 flex-col gap-6">
          <h2 className="text-3xl font-bold tracking-tight text-primary-700 sm:text-4xl">
            {title}
          </h2>
          <Markdown className="prose prose-primary">{description}</Markdown>
          {buttons.length > 0 && (
            <div className="mt-4 flex flex-col flex-wrap gap-3 xs:flex-row">
              {buttons.map((button) => (
                <Button
                  key={button.id}
                  text={button.text}
                  type={button.type}
                  size={button.size}
                  href={button.href}
                  arrow={button.arrow}
                  newTab={button.newTab}
                  analyticsId={button.plausibleEvent}
                />
              ))}
            </div>
          )}
        </div>
        <div
          inert={true}
          className="w-full max-w-80 shrink-0 rounded-[3rem] bg-slate-900 p-2.5 shadow-2xl lg:-my-12"
        >
          {/* The email as a phone shows it, its top: drawn as wide as a
              phone's screen, and smaller, to fit this one */}
          <div className="h-[40rem] overflow-hidden rounded-[2.5rem] bg-white">
            <iframe
              title={uiText(locale).emailPreview}
              srcDoc={email}
              // Nothing in it runs; its pictures load.
              sandbox=""
              className="h-full w-full"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
