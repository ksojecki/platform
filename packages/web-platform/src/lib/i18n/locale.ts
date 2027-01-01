export type AppLocale = 'en' | 'pl';

const localeTag: Record<AppLocale, string> = {
  en: 'en-GB',
  pl: 'pl-PL',
};

/** Maps an i18next language tag to the supported application locale. */
export function normalizeAppLocale(language: string | undefined): AppLocale {
  return language?.toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

export function formatMoney(cents: number, currency: string, locale: AppLocale): string {
  return new Intl.NumberFormat(localeTag[locale], {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatDate(value: string | Date, locale: AppLocale): string {
  const dateOnly = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateOnly
    ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12))
    : value instanceof Date
      ? value
      : new Date(value);

  return new Intl.DateTimeFormat(localeTag[locale], {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(dateOnly ? { timeZone: 'UTC' } : {}),
  }).format(date);
}

export function formatMonth(
  month: number,
  locale: AppLocale,
  style: 'long' | 'short' = 'long',
): string {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Month must be an integer from 1 to 12; received ${month}.`);
  }

  return new Intl.DateTimeFormat(localeTag[locale], { month: style, timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, month - 1, 1)),
  );
}

export function formatMonthShort(month: number, locale: AppLocale): string {
  return formatMonth(month, locale, 'short');
}

export function formatCompactMoney(cents: number, locale: AppLocale): string {
  return new Intl.NumberFormat(localeTag[locale], {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(cents / 100);
}
