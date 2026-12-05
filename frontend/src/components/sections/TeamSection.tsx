import { EnvelopeIcon } from "@heroicons/react/24/solid";
import Image from "../elements/Image";
import Markdown from "../elements/Markdown";
import Button from "../elements/Button";
import { SocialMediaIcon } from "../elements/SocialMediaIcon";
import CopyButton from "../elements/CopyButton";
import type { StrapiGlobal, StrapiTeamSection } from "@/types/generated/strapi";

interface TeamSectionProps extends StrapiTeamSection {
  global: StrapiGlobal;
}

export default function TeamSection({
  title,
  emailCopiedText,
  teamMembers,
  global,
}: TeamSectionProps) {
  return (
    <section className="bg-slate-50 px-4 py-12 pt-24 lg:px-8">
      <div className="container flex flex-col gap-12 lg:max-w-3xl">
        <h2 className="inline-block max-w-full text-2xl font-semibold tracking-tight wrap-break-word text-primary-700 xs:text-2xl xs:font-bold sm:text-3xl">
          {title}
        </h2>
        <ul role="list" className="flex flex-col gap-12">
          {teamMembers?.map((teamMember) => (
            <li
              key={teamMember.name}
              className="flex flex-col gap-8 sm:flex-row sm:gap-10"
            >
              {teamMember.image && (
                // A 4:5 portrait however long the bio beside it: the row
                // would otherwise stretch it to the text's height.
                <Image
                  className="aspect-4/5 w-52 flex-none self-start rounded-2xl object-cover"
                  data={teamMember.image}
                />
              )}
              <div className="max-w-xl flex-auto">
                <h3 className="text-lg leading-8 font-semibold tracking-tight text-slate-900">
                  {teamMember.name}
                </h3>
                {teamMember.role && (
                  <p className="text-base leading-7 text-slate-600">
                    {teamMember.role}
                  </p>
                )}
                {teamMember.bio && (
                  <Markdown className="prose mt-6 w-full prose-primary">
                    {teamMember.bio}
                  </Markdown>
                )}
                {teamMember.email || teamMember.socialMediaLinks.length ? (
                  <div className="mt-6 flex gap-2">
                    {teamMember.email && (
                      <CopyButton
                        textToCopy={teamMember.email}
                        copiedText={emailCopiedText}
                        closeText={global.closeText}
                        size="link"
                        type="text"
                        className="text-slate-400"
                      >
                        <EnvelopeIcon className="h-6 w-6" />
                      </CopyButton>
                    )}
                    {teamMember.socialMediaLinks?.map((socialMediaLink) => (
                      <Button
                        key={socialMediaLink.id}
                        href={socialMediaLink.href}
                        newTab={true}
                        noIcon={true}
                        size="link"
                        type="text"
                        className="text-slate-400"
                      >
                        <SocialMediaIcon type={socialMediaLink.type} />
                      </Button>
                    ))}
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
