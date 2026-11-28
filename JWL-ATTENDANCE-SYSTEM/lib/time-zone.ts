export function getDateInTimeZone(
  timeZone: string,
  daysAhead = 0,
  instant = new Date(),
): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);

  return new Date(Date.UTC(year, month - 1, day + daysAhead))
    .toISOString()
    .slice(0, 10);
}
