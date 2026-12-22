"use client";

import { useFormatter } from "next-intl";

// Formats a calendar day (YYYY-MM-DD) in the reader's language, without moving it by a time zone.
export const useDayFormat = () => {
  const format = useFormatter();
  return (day: string, options: { weekday?: "short" | "long"; day?: "numeric"; month?: "short" | "long" }) =>
    format.dateTime(new Date(`${day}T00:00:00Z`), { ...options, timeZone: "UTC" });
};
