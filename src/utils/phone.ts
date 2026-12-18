/**
 * Converts Arabic-Indic (٠-٩) and Extended Arabic-Indic / Persian (۰-۹) digits
 * into standard ASCII digits and strips non-digit characters (optionally keeping '+').
 */
export function normalizePhoneDigits(raw: string, allowPlus = false): string {
  const ascii = (raw ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  return allowPlus ? ascii.replace(/[^0-9+]/g, '') : ascii.replace(/[^0-9]/g, '');
}
