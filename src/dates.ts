// Dates are plain text like "2026-12-20", so time zones cannot shift them.

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export function addDays(date: string, days: number): string {
  const time = Date.parse(date + "T00:00:00Z") + days * DAY_IN_MS;
  return new Date(time).toISOString().slice(0, 10);
}

export function daysBetween(start: string, end: string): number {
  return Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / DAY_IN_MS);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDate(date: string): string {
  return MONTHS[Number(date.slice(5, 7)) - 1] + " " + Number(date.slice(8, 10));
}

export function chineseDate(date: string): string {
  return Number(date.slice(5, 7)) + "月" + Number(date.slice(8, 10)) + "日";
}

// Every channel writes dates its own way. Returns null if the text is not a date.
export function readDate(text: string): string | null {
  const value = text.trim();
  let result = "";

  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const american = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const words = value.match(/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/);
  if (iso) {
    // Keep the store's local date. "2026-12-03T21:14:05-08:00" is Dec 3 in California.
    result = iso[1] + "-" + iso[2] + "-" + iso[3];
  } else if (american) {
    result = american[3] + "-" + american[1].padStart(2, "0") + "-" + american[2].padStart(2, "0");
  } else if (words && MONTHS.includes(words[1])) {
    const month = String(MONTHS.indexOf(words[1]) + 1).padStart(2, "0");
    result = words[3] + "-" + month + "-" + words[2].padStart(2, "0");
  }

  // Refuse dates that do not exist, such as 2026-02-31.
  if (result === "" || Number.isNaN(Date.parse(result + "T00:00:00Z")) || addDays(result, 0) !== result) {
    return null;
  }
  return result;
}
