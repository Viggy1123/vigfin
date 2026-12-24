import { expect, it } from 'vitest';
import { googleLink, icsFile, suggestions, timeLeft, toInput, whenLabel } from '../../src/lib/partyPlan';

it('counts down in words that fit', () => {
  expect(timeLeft(65_000)).toBe('1:05');
  expect(timeLeft(3_665_000)).toBe('1:01:05');
  expect(timeLeft(27 * 3_600_000)).toBe('1 day 3 h');
  expect(timeLeft(-5)).toBe('0:00');
});
it('suggests evenings that are still to come', () => {
  const friday = new Date(2026, 11, 25, 21).getTime();
  expect(suggestions(friday).map((s) => s.label)).toEqual(['Tomorrow 8 PM']);
  const monday = new Date(2026, 11, 21, 12).getTime();
  expect(suggestions(monday).map((s) => s.label)).toEqual(['Tonight 8 PM', 'Tomorrow 8 PM', 'Saturday 8 PM']);
  for (const s of suggestions(monday)) expect(new Date(toInput(s.at)).getTime()).toBe(s.at);
  expect(whenLabel(suggestions(monday)[1].at, monday)).toMatch(/^Tomorrow, 8:00/);
});
it('makes calendar entries', () => {
  const e = { title: 'Rock, Paper; Movie '.repeat(6), at: Date.UTC(2026, 11, 26, 4), length: 5400, url: 'https://x.example/party/123456', code: '123456' };
  const ics = icsFile(e);
  expect(ics).toContain('DTSTART:20261226T040000Z\r\n');
  expect(ics).toContain('DTEND:20261226T053000Z\r\n');
  expect(ics).toContain('Rock\\, Paper\\;');
  for (const l of ics.split('\r\n')) expect(l.length).toBeLessThanOrEqual(75);
  expect(new URL(googleLink(e)).searchParams.get('dates')).toBe('20261226T040000Z/20261226T053000Z');
});
