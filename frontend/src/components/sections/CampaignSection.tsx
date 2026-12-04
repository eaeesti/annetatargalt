"use client";

import { format } from "@/utils/string";
import Markdown from "../elements/Markdown";
import Button from "../elements/Button";
import { formatAmount } from "@/utils/money";
import { localeOf } from "@/utils/locale";
import useSWR from "swr";
import { fetcher } from "@/utils/react";
import { getStrapiURL } from "@/utils/strapi";
import { useEffect, useRef, useState } from "react";
import type {
  StrapiCampaignSection,
  StrapiGlobal,
} from "@/types/generated/strapi";

// https://stackoverflow.com/a/67826055/12123296
function useOnScreen(ref: React.RefObject<HTMLElement | null>) {
  const [isOnScreen, setIsOnScreen] = useState(false);
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    observerRef.current = new IntersectionObserver(([entry]) =>
      setIsOnScreen(entry.isIntersecting),
    );
  }, []);

  useEffect(() => {
    if (ref.current && observerRef.current) {
      observerRef.current.observe(ref.current);
    }

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, [ref]);

  return isOnScreen;
}

interface TimeRemaining {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  ended: boolean;
}

interface CountdownProps {
  endDate: string;
  countdownText: string;
}

function Countdown({ endDate, countdownText }: CountdownProps) {
  const [timeRemaining, setTimeRemaining] = useState<TimeRemaining | null>(
    null,
  );

  useEffect(() => {
    const calculateTimeRemaining = () => {
      const now = new Date().getTime();
      const end = new Date(endDate).getTime();
      const distance = end - now;

      if (distance < 0) {
        setTimeRemaining({
          days: 0,
          hours: 0,
          minutes: 0,
          seconds: 0,
          ended: true,
        });
        return;
      }

      const days = Math.floor(distance / (1000 * 60 * 60 * 24));
      const hours = Math.floor(
        (distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60),
      );
      const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((distance % (1000 * 60)) / 1000);

      setTimeRemaining({ days, hours, minutes, seconds, ended: false });
    };

    calculateTimeRemaining();
    const interval = setInterval(calculateTimeRemaining, 1000);

    return () => clearInterval(interval);
  }, [endDate]);

  if (!timeRemaining) {
    return null;
  }

  if (timeRemaining.ended) {
    return null;
  }

  const formattedText = format(countdownText, {
    days: String(timeRemaining.days),
    hours: String(timeRemaining.hours),
    minutes: String(timeRemaining.minutes),
    seconds: String(timeRemaining.seconds),
  });

  return (
    <Markdown className="text-lg md:text-xl [&_strong]:font-bold [&_strong]:text-primary-700">
      {formattedText}
    </Markdown>
  );
}

export default function CampaignSection({
  id,
  title,
  topText,
  bottomText,
  goals,
  decoration,
  endDate,
  countdownText,
  ctaButtonHref,
  ctaButtonText,
  global,
}: StrapiCampaignSection & { global: StrapiGlobal }) {
  const [progress, setProgress] = useState(0);
  // The time of the first render, read once. Reading the clock in the render
  // itself is impure, and the React Compiler may cache the result.
  const [renderedAt] = useState(() => Date.now());
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const progressBarOnScreen = useOnScreen(progressBarRef);

  // The backend counts between the section's own start and end dates, and
  // only for a section on a published page: a draft's preview has no sum,
  // so the section stays hidden there.
  // A 404's reply has no campaignSum.
  const { data, error } = useSWR<{ campaignSum?: number }>(
    getStrapiURL(`/api/stats/campaign/${id}`),
    fetcher,
  );
  const campaignSum = data?.campaignSum;

  const goalsArray = Array.isArray(goals)
    ? goals.filter((g): g is number => typeof g === "number")
    : [];

  const amount = typeof campaignSum === "number" ? campaignSum / 100 : 0;

  const goal =
    goalsArray.find((g) => amount < g) ??
    goalsArray[goalsArray.length - 1] ??
    0;
  const percentage = (amount / goal) * 100;

  useEffect(() => {
    if (progress === percentage) return;
    if (!progressBarOnScreen) return;

    if (percentage - progress < 0.1) {
      // Use setTimeout to avoid synchronous setState in effect
      setTimeout(() => setProgress(percentage), 0);
      return;
    }

    setTimeout(() => {
      setProgress(progress + (percentage - progress) * 0.1);
    }, 16);
  }, [progress, data, progressBarOnScreen, percentage]);

  // Hide entire section if campaign has ended
  if (endDate && renderedAt > new Date(endDate).getTime()) {
    return null;
  }

  if (error || (data && typeof campaignSum !== "number")) return;

  const amountProgress = (progress / 100) * goal;

  const locale = localeOf(global);
  const numbers = {
    amount: formatAmount(Math.floor(amountProgress), locale),
    goal: formatAmount(goal, locale),
    remainingUntilGoal: formatAmount(Math.ceil(goal - amountProgress), locale),
  };

  return (
    <div className="bg-white text-slate-600">
      <div
        className="h-16 w-full bg-top bg-repeat-x xs:h-20 sm:h-24 md:h-32"
        style={{
          backgroundImage: `url(${decoration?.url})`,
          backgroundSize: "auto 100%",
        }}
      />
      <div
        id="progress"
        className="mx-auto flex max-w-6xl flex-col space-y-12 px-4 pt-16 pb-32 text-center sm:pt-32"
      >
        <h2 className="mb-8 text-2xl font-bold text-primary-700 md:text-4xl">
          {title}
        </h2>
        {topText && (
          <Markdown className="prose prose-lg max-w-full text-slate-600 [&_strong]:text-2xl [&_strong]:whitespace-nowrap [&_strong]:text-primary-700">
            {format(topText, numbers)}
          </Markdown>
        )}
        <div
          ref={progressBarRef}
          className="w-full overflow-hidden rounded-lg bg-slate-200"
        >
          {percentage ? (
            <div
              className="overflow-hidden bg-primary-700 text-sm text-white lg:text-base"
              style={{ width: `${progress}%` }}
            >
              {progress.toFixed(1)}%
            </div>
          ) : (
            <>&nbsp;</>
          )}
        </div>
        {bottomText && (
          <div className="flex justify-center">
            <div className="prose-md prose max-w-full rounded-2xl bg-slate-50 p-8 text-slate-600 lg:px-12 [&_strong]:text-2xl [&_strong]:text-primary-700">
              <Markdown>{bottomText}</Markdown>
            </div>
          </div>
        )}
        {endDate && countdownText && (
          <Countdown endDate={endDate} countdownText={countdownText} />
        )}
        {ctaButtonHref && ctaButtonText && (
          <div className="flex justify-center">
            <Button
              href={ctaButtonHref}
              text={ctaButtonText}
              type="primary"
              size="xl"
            />
          </div>
        )}
      </div>
    </div>
  );
}
