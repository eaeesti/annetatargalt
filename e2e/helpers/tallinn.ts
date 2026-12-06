/** The time it is in Tallinn, in minutes from midnight. */
function tallinnMinutes() {
  const [hour = 0, minute = 0] = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Tallinn",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  })
    .format(new Date())
    .split(":")
    .map(Number);
  return hour * 60 + minute;
}

/**
 * How long before an hour that changes what the backend does a test doesn't
 * count on what it did before: one that started just before could end
 * after it.
 */
const MARGIN_MINUTES = 10;

/**
 * Whether it's the daytime in Tallinn, when the backend sends reminders and
 * tells the team of the day's calls (09:00 to 21:00), for a while yet.
 */
export function daytimeInTallinn() {
  const now = tallinnMinutes();
  return now >= 9 * 60 && now < 21 * 60 - MARGIN_MINUTES;
}

/**
 * Whether a call can still be for today in Tallinn, for a while yet: until
 * 18:00, as the backend's CALL_TODAY_UNTIL_HOUR.
 */
export function callsTodayInTallinn() {
  return tallinnMinutes() < 18 * 60 - MARGIN_MINUTES;
}

/** A day in Tallinn some days from today, as the gift form writes one. */
export function tallinnDay(daysAhead = 0) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Tallinn",
  }).format(new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000));
}
