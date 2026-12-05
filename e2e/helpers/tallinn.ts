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
