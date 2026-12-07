"use client";

interface SkipLinkProps {
  text: string;
}

/**
 * For keyboard users: the first Tab, past the banner and the menu. It moves
 * the focus to the page's content without going to "#main": that would add
 * an entry to the browser's history that Next.js doesn't know, and a form's
 * steps after it would have Next.js reload the page on Back, losing what was
 * typed. Without JavaScript, it goes there as any link does.
 */
export default function SkipLink({ text }: SkipLinkProps) {
  return (
    <a
      href="#main"
      onClick={(event) => {
        const main = document.getElementById("main");
        if (!main) return;
        event.preventDefault();
        main.focus();
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-primary-800 focus:shadow-lg"
    >
      {text}
    </a>
  );
}
