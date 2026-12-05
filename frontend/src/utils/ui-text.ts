import type { Locale } from "./locale";

/**
 * Labels only screen readers announce (and the skip link, which only the
 * keyboard shows). Everything visible comes from Strapi; these are too small
 * to be worth an editor's attention there.
 */
const UI_TEXT = {
  et: {
    openMenu: "Ava menüü",
    closeMenu: "Sulge menüü",
    breadcrumbs: "Leivapururada",
    fewerAdults: "Vähem täiskasvanuid",
    moreAdults: "Rohkem täiskasvanuid",
    fewerChildren: "Vähem lapsi",
    moreChildren: "Rohkem lapsi",
    close: "Sulge",
    language: "Keel",
    skipToContent: "Liigu sisu juurde",
    splitBorder: "Jaotus <%= left %> ja <%= right %> vahel",
    opensInNewTab: "avaneb uuel vahelehel",
    wrapperRedDots: "Valged täpid punasel",
    wrapperFirs: "Kuused",
    wrapperFrost: "Härmatis",
    wrapperGreen: "Roheline",
    wrapperConfetti: "Konfetid",
    wrapperKraft: "Südamed pruunil paberil",
    emailPreview: "E-kirja eelvaade",
    giftSteps: "Kingituse sammud",
  },
  en: {
    openMenu: "Open main menu",
    closeMenu: "Close menu",
    breadcrumbs: "Breadcrumbs",
    fewerAdults: "Fewer adults",
    moreAdults: "More adults",
    fewerChildren: "Fewer children",
    moreChildren: "More children",
    close: "Close",
    language: "Language",
    skipToContent: "Skip to content",
    splitBorder: "Split between <%= left %> and <%= right %>",
    opensInNewTab: "opens in a new tab",
    wrapperRedDots: "White dots on red",
    wrapperFirs: "Little firs",
    wrapperFrost: "Frost",
    wrapperGreen: "Green",
    wrapperConfetti: "Confetti",
    wrapperKraft: "Hearts on brown paper",
    emailPreview: "Preview of the email",
    giftSteps: "Steps of the gift",
  },
} satisfies Record<Locale, Record<string, string>>;

export function uiText(locale: Locale) {
  return UI_TEXT[locale];
}

/** A wrapping paper's name, for its swatch: by its id ("red-dots" is
 * wrapperRedDots), or the id itself. */
export function wrapperName(locale: Locale, id: string): string {
  const words = id
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  const key = `wrapper${words.join("")}`;
  const texts: Record<string, string> = UI_TEXT[locale];
  return texts[key] ?? id;
}
