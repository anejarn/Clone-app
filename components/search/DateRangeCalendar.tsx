"use client";

import { startOfToday } from "date-fns";
import { DayPicker, type Locale } from "react-day-picker";
import { arMA, de, enGB, es, fr, it, nl } from "react-day-picker/locale";
import { useSiteI18n } from "@/components/i18n/SiteI18n";
import type { GuestLocale } from "@/lib/i18n/locales";
import type { DateRange } from "@/lib/search/useSearchDraft";

/** The calendar's own texts (months, weekdays, labels read aloud), one per guest language. */
const CALENDAR_LOCALE: Record<GuestLocale, Locale> = { fr, es, en: enGB, it, nl, de, ar: arMA };

export function DateRangeCalendar({
  value,
  onChange,
  months = 2,
}: {
  value?: DateRange;
  onChange: (r: DateRange | undefined) => void;
  months?: number;
}) {
  const today = startOfToday();
  const { locale, dir } = useSiteI18n();
  return (
    <DayPicker
      mode="range"
      locale={CALENDAR_LOCALE[locale]}
      // Right to left in Arabic (months, weeks and arrows mirrored), Latin digits everywhere.
      dir={dir}
      numerals="latn"
      numberOfMonths={months}
      selected={value?.from ? { from: value.from, to: value.to } : undefined}
      onSelect={(r) => onChange(r ? { from: r.from, to: r.to } : undefined)}
      disabled={{ before: today }}
      startMonth={today}
      excludeDisabled
      defaultMonth={value?.from ?? today}
    />
  );
}
