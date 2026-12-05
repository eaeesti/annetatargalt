import Button from "../Button";
import type { StrapiGiftForm } from "@/types/generated/strapi";

interface GiftSkeletonProps {
  texts: StrapiGiftForm;
}

/**
 * A gift's page before its gift has come: a present in the shape of the
 * one that will be there, and its button, waiting. Also what the page is as
 * served, before the browser has the link's token, which only it has.
 */
export default function GiftSkeleton({ texts }: GiftSkeletonProps) {
  return (
    <div
      className="flex flex-col items-center gap-6 text-center"
      aria-busy={true}
    >
      <div className="h-9 w-72 max-w-full animate-pulse rounded-lg bg-slate-200 sm:h-10" />
      <div className="-mt-3 h-6 w-40 animate-pulse rounded bg-slate-100" />
      {/* The box, as tall as the real one */}
      <div className="relative h-60 w-full max-w-md animate-pulse overflow-hidden rounded-xl bg-slate-200">
        <div className="absolute inset-y-0 left-1/2 w-6 -translate-x-1/2 bg-slate-300" />
        <div className="absolute inset-x-0 top-24 h-6 bg-slate-300" />
      </div>
      <Button
        type="primary"
        size="lg"
        buttonType="button"
        disabled={true}
        text={texts.openButtonText}
      />
    </div>
  );
}
