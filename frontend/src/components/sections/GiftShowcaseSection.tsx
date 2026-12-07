import Button from "../elements/Button";
import Image from "../elements/Image";
import Markdown from "../elements/Markdown";
import { findGiftFormSection } from "@/utils/cms";
import { giftSettings, type GiftOptions } from "@/utils/gift";
import { boxPath } from "@/utils/gift-box";
import { localeOf } from "@/utils/locale";
import { getStrapiURL, readStrapiJson } from "@/utils/strapi";
import type {
  StrapiGiftShowcaseSection,
  StrapiGlobal,
} from "@/types/generated/strapi";

interface GiftShowcaseSectionProps extends StrapiGiftShowcaseSection {
  global: StrapiGlobal;
}

/**
 * The paper the gift form starts with, as the backend offers it, kept an
 * hour: null when it can't say.
 */
async function firstPaper() {
  try {
    const response = await fetch(getStrapiURL("/api/gift/options"), {
      next: { revalidate: 3600 },
    });
    if (!response.ok) return null;
    const { wrappers } = await readStrapiJson<GiftOptions>(response);
    return wrappers[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * The gift form shown off: beside a text, a phone with a gift's email as
 * its recipient sees it: the site's logo, the wrapped box (the email's own
 * picture of it) and, in words of the section's own that name no one, a
 * heading, a text and the gift form's button to open it. Only a picture:
 * nothing in the phone can be used. Nothing where the page's language has
 * no gift form, as the form wouldn't take one.
 */
export default async function GiftShowcaseSection({
  title,
  description,
  buttons,
  emailHeading,
  emailText,
  global,
}: GiftShowcaseSectionProps) {
  const [form, paper] = await Promise.all([
    findGiftFormSection(localeOf(global)),
    firstPaper(),
  ]);
  if (!form?.gift || !paper || !giftSettings(global)) return null;
  const logo = global.navbar?.logo;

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
          <div className="flex h-[40rem] flex-col items-center justify-center gap-6 overflow-hidden rounded-[2.5rem] bg-slate-100 px-3 pb-8">
            {logo && <Image data={logo} className="h-10 w-auto" />}
            <div className="w-full overflow-hidden rounded-xl bg-white shadow-xs">
              {/* oxlint-disable-next-line next/no-img-element -- the email's own picture, kept for good */}
              <img
                src={boxPath(paper)}
                width={600}
                height={240}
                alt=""
                // Its middle, taller than at the phone's width
                className="block h-44 w-full object-cover"
                style={{ background: paper.paper }}
              />
              <div className="flex flex-col gap-3 px-5 pt-5 pb-6 text-[15px] leading-relaxed text-slate-700">
                <h3 className="text-xl font-bold text-primary-700">
                  {emailHeading}
                </h3>
                {emailText && <p>{emailText}</p>}
                {form.gift.openButtonText && (
                  <span className="mx-auto mt-1 rounded-lg bg-primary-700 px-6 py-2.5 font-semibold text-white">
                    {form.gift.openButtonText}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
