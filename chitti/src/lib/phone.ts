/** Phone-number hygiene: accept local formats like "01764325319" and store them in international form. */

const TZ_COUNTRY: Record<string, string> = {
  "Asia/Dhaka": "880",
  "Asia/Kolkata": "91",
  "Asia/Karachi": "92",
  "Asia/Kathmandu": "977",
  "Asia/Colombo": "94",
  "Asia/Dubai": "971",
  "Asia/Riyadh": "966",
  "Asia/Singapore": "65",
  "Asia/Kuala_Lumpur": "60",
  "Asia/Jakarta": "62",
  "Asia/Bangkok": "66",
  "Asia/Manila": "63",
  "Asia/Tokyo": "81",
  "Asia/Seoul": "82",
  "Asia/Shanghai": "86",
  "Asia/Ho_Chi_Minh": "84",
  "Asia/Yangon": "95",
  "Asia/Kabul": "93",
  "Europe/London": "44",
  "Europe/Berlin": "49",
  "Europe/Madrid": "34",
  "Europe/Paris": "33",
  "Europe/Rome": "39",
  "Europe/Istanbul": "90",
  "Europe/Lagos": "234",
  "Africa/Nairobi": "254",
  "Africa/Johannesburg": "27",
  "Africa/Cairo": "20",
  "Africa/Casablanca": "212",
  "America/New_York": "1",
  "America/Chicago": "1",
  "America/Los_Angeles": "1",
  "America/Toronto": "1",
  "America/Mexico_City": "52",
  "America/Sao_Paulo": "55",
  "America/Bogota": "57",
  "America/Lima": "51",
  "America/Buenos_Aires": "54",
  "Australia/Sydney": "61",
  "Pacific/Auckland": "64",
};

export function countryForTimezone(timezone: string): string {
  return TZ_COUNTRY[(timezone || "").trim()] ?? "";
}

/**
 * Turns user input into digits suitable for WhatsApp.
 * "+8801712345678" and "8801712345678" are kept; a local number such as "01712345678"
 * gets the country code inferred from the owner's timezone (e.g. 880 for Asia/Dhaka).
 */
export function normalizePhone(raw: string, timezone = ""): string {
  const text = (raw || "").trim();
  const explicitIntl = text.startsWith("+");
  let digits = text.replace(/[^\d]/g, "");
  if (!digits) return "";
  digits = digits.replace(/^00/, "");
  const cc = countryForTimezone(timezone);
  if (!explicitIntl && cc && /^0\d{7,11}$/.test(digits)) digits = cc + digits.replace(/^0+/, "");
  return digits;
}

/** Best-effort country code for a raw number (used when a caller has no timezone context). */
export const looksInternational = (digits: string) => digits.length >= 11 && !digits.startsWith("0");

export function phoneError(digits: string) {
  if (digits.length < 10 || digits.length > 15) return "Enter the WhatsApp number with country code, e.g. 8801712345678 (or a local number like 01712345678)";
  return null;
}
