/**
 * Turns a parent's phone number, as the school typed it, into the form
 * WhatsApp wants: digits only, with India's country code (919876543210).
 * Returns null when it isn't an Indian mobile number, so nothing is sent to
 * a landline or a typo.
 */
export function toWhatsAppNumber(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 14 && digits.startsWith("0091"))
    digits = digits.slice(4);
  else if (digits.length === 13 && digits.startsWith("091"))
    digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith("91"))
    digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0"))
    digits = digits.slice(1);
  // Indian mobile numbers are 10 digits starting with 6, 7, 8 or 9.
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `91${digits}`;
}

/** 919876543210 → "+91 98765 43210", for the message log. */
export function formatWhatsAppNumber(phone: string): string {
  const local = phone.startsWith("91") ? phone.slice(2) : phone;
  if (local.length !== 10) return `+${phone}`;
  return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
}
