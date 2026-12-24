import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, episodeLabel, type Item } from '../api/jellyfin';

// Small things shared by the party's queue and scheduled parties.

export const titleOf = (it?: Item | null) => (it ? (it.Type === 'Episode' ? `${it.SeriesName} · ${episodeLabel(it)}` : it.Name) : '');
export const useItem = (id?: string) => useQuery({ queryKey: ['item', id], queryFn: () => api.item(id!), enabled: !!id, staleTime: 60_000 });

/** Renders again every second while `on`. */
export function useSeconds(on: boolean) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [on]);
}

const two = (n: number) => String(n).padStart(2, '0');
/** "4:05", "1:04:05" or "2 days 3 h" */
export function timeLeft(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d} ${d === 1 ? 'day' : 'days'}${h % 24 ? ` ${h % 24} h` : ''}`;
  }
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

export const clockTime = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** "Today, 8:00 PM", "Tomorrow, 8:00 PM" or "Fri, Jan 2, 8:00 PM" */
export function whenLabel(at: number, now = Date.now()) {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(at) - day(now)) / 86_400_000);
  const d = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : new Date(at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  return `${d}, ${clockTime(at)}`;
}

/** What <input type="datetime-local"> reads and writes: local time, without a zone. */
export function toInput(at: number) {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
/** Evenings people are likely to mean. */
export function suggestions(now = Date.now()) {
  const evening = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return d.setHours(20, 0, 0, 0);
  };
  const saturday = (6 - new Date(now).getDay() + 7) % 7;
  const all = [
    { label: 'Tonight 8 PM', at: evening(0) },
    { label: 'Tomorrow 8 PM', at: evening(1) },
    ...(saturday > 1 ? [{ label: 'Saturday 8 PM', at: evening(saturday) }] : []),
  ];
  return all.filter((x) => x.at > now + 5 * 60_000);
}

// ---------- calendar ----------
export interface CalendarEvent {
  title: string;
  at: number;
  /** Seconds. */
  length: number;
  url: string;
  code: string;
}
const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d+/g, '');
const details = (e: CalendarEvent) => `Join here: ${e.url}\nParty code: ${e.code}`;
export const googleLink = (e: CalendarEvent) =>
  `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: `Watch party: ${e.title}`, dates: `${stamp(e.at)}/${stamp(e.at + e.length * 1000)}`, details: details(e) })}`;

export function icsFile(e: CalendarEvent, now = Date.now()) {
  const plain = (s: string) => s.replace(/([\\,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Vigfin//Watch party//EN', 'BEGIN:VEVENT',
    `UID:party-${e.code}-${stamp(e.at)}@vigfin`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(e.at)}`, `DTEND:${stamp(e.at + e.length * 1000)}`,
    `SUMMARY:${plain(`Watch party: ${e.title}`)}`, `DESCRIPTION:${plain(details(e))}`, `URL:${e.url}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Watch party', 'TRIGGER:-PT15M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR',
  ];
  // calendar files allow 75 bytes per line; longer ones go on after a line break and a space
  const fold = (l: string) => {
    const out: string[] = [];
    let part = '';
    for (const ch of l) {
      if (new TextEncoder().encode(part + ch).length > (out.length ? 73 : 74)) {
        out.push(part);
        part = '';
      }
      part += ch;
    }
    return [...out, part].join('\r\n ');
  };
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
export function downloadIcs(e: CalendarEvent) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([icsFile(e)], { type: 'text/calendar' }));
  a.download = 'watch-party.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
