import Banner from "./Banner";
import Footer from "./Footer";
import Navbar from "./Navbar";
import Section from "./Section";
import SkipLink from "./SkipLink";
import type {
  StrapiGlobal,
  StrapiPage,
  StrapiSpecialPage,
  StrapiCause,
  StrapiOrganization,
  StrapiBlogPost,
} from "@/types/generated/strapi";
import { localeOf, type LanguageLink } from "@/utils/locale";
import { uiText } from "@/utils/ui-text";

interface PageProps {
  page: StrapiPage | StrapiSpecialPage;
  global: StrapiGlobal;
  entity?: StrapiCause | StrapiOrganization | StrapiBlogPost;
  /** The languages to choose between; no choice is shown without them. */
  languages?: LanguageLink[];
}

export default function Page({ page, global, entity, languages }: PageProps) {
  // The menu's Donate button would only lead back to the form on this page:
  // not on the gift form's, as it leads to the ordinary one.
  const hasDonationForm =
    page?.sections?.some(
      (section) =>
        section.__component === "sections.donation-section" && !section.gift,
    ) ?? false;

  return (
    <>
      <SkipLink text={uiText(localeOf(global)).skipToContent} />
      <Banner
        topBannerText={global.topBannerText}
        closeText={global.closeText}
      />
      <Navbar global={global} languages={languages} hideCta={hasDonationForm} />
      {/* A column, as the page's body is, so the sections sit as before, and
          as tall as the window leaves it: a short page's footer stays at the
          bottom, with a section that grows (a loader, say) filling the rest. */}
      <main id="main" tabIndex={-1} className="flex grow flex-col outline-none">
        {page?.sections?.map((section) => (
          <Section
            // Ids count per kind of section, so two kinds can share one.
            key={`${section.__component}-${section.id}`}
            section={section}
            global={global}
            page={page}
            entity={entity}
          />
        ))}
      </main>
      <Footer global={global} languages={languages} />
    </>
  );
}
