/** Number and money formats shared by the elements (Intl, the element's locale). */

const lang = (locale: string) => String(locale || 'en').split('-')[0].toLowerCase() || 'en';

/**
 * Money as the visitor reads it: 2 decimals from 1 up, up to 4 below
 * (`€0.0042`), 2 significant digits for very small amounts.
 */
export function formatMoney(amount: number, currency: string, locale = 'en'): string {
  const value = Number(amount) || 0;
  const abs = Math.abs(value);
  const digits: Intl.NumberFormatOptions =
    abs === 0 || abs >= 1
      ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      : abs >= 0.01
        ? { minimumFractionDigits: 2, maximumFractionDigits: 4 }
        : { maximumSignificantDigits: 2 };
  try {
    return new Intl.NumberFormat(lang(locale), { style: 'currency', currency: currency || 'EUR', ...digits }).format(value);
  } catch {
    // an unknown currency code
    return `${new Intl.NumberFormat(lang(locale), digits).format(value)} ${currency}`;
  }
}

export function formatNumber(value: number, locale = 'en'): string {
  return new Intl.NumberFormat(lang(locale), { maximumFractionDigits: 0 }).format(Number(value) || 0);
}
