export function formatContentDate(value: string, now = new Date()): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown date";
  const formatted = () => date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  if (date.getTime() > now.getTime()) return formatted();
  // Compare local calendar dates, so midnight and DST are handled consistently.
  const calendarDay = (day: Date) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
  const days = Math.round((calendarDay(now) - calendarDay(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return days <= 30 ? `${days} days ago` : formatted();
}
