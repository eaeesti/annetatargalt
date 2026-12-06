/** The hour it is in Tallinn, 0 to 23. */
function tallinnHour() {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Tallinn",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
}

/**
 * Whether it's the daytime in Tallinn, when the backend sends reminders and
 * tells the team of the day's calls (09:00 to 21:00).
 */
export function daytimeInTallinn() {
  const hour = tallinnHour();
  return hour >= 9 && hour < 21;
}

/**
 * Whether a call can still be for today in Tallinn: until 18:00, as the
 * backend's CALL_TODAY_UNTIL_HOUR.
 */
export function callsTodayInTallinn() {
  return tallinnHour() < 18;
}

/** A day in Tallinn some days from today, as the gift form writes one. */
export function tallinnDay(daysAhead = 0) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Tallinn",
  }).format(new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000));
}
