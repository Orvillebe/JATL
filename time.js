/**
 * JATL time input - reads what people type in an hours field.
 *
 * Responsibilities:
 *   - parseTime: turn free input into minutes, or refuse it (null). Never guess.
 *   - formatClock: minutes as h:mm, the form the field shows after reading the input.
 *
 * Pure functions, no DOM: used by app.js (Helpers) and tested in tests/time.test.js.
 *
 * Accepted (case and spaces do not matter, comma = point):
 *   1:30         hours:minutes
 *   1.5  1,5  2  a bare number is hours
 *   90m  40min  40 minuten  1 minuut
 *   2u  2 uur  1.5u  2h  2 hr
 *   1u30  1u30m  1h30  1 uur 30 min  1u 30
 * Refused: anything else (e.g. "40mn", "abc", "1:75"), and more than MAX_MINUTES.
 * Before 2026-11-27, unknown input fell back to "number in front = hours", so "40min" became 40 hours.
 */

(function (root) {
  // One field is one day: more than 24 hours cannot be right. This also stops a bare "40"
  // (meant as minutes, read as hours) from being saved.
  const MAX_MINUTES = 24 * 60;

  const NUM = '(\\d+(?:\\.\\d+)?)';
  const MIN_UNIT = '(?:m|min|mins|minuut|minuten)';
  const HOUR_UNIT = '(?:u|uur|uren|h|hr|hrs)';

  const patterns = [
    // 1:30
    [new RegExp('^(\\d+):(\\d{1,2})$'), m => +m[2] < 60 ? +m[1] * 60 + +m[2] : null],
    // 40min, 90 m, 1 minuut
    [new RegExp(`^(\\d+)\\s*${MIN_UNIT}$`), m => +m[1]],
    // 1u30, 1u30m, 1h 30 min, 1 uur 30 minuten
    [new RegExp(`^(\\d+)\\s*${HOUR_UNIT}\\s*(\\d{1,2})\\s*(?:${MIN_UNIT})?$`), m => +m[2] < 60 ? +m[1] * 60 + +m[2] : null],
    // 2u, 1.5 uur, 2h
    [new RegExp(`^${NUM}\\s*${HOUR_UNIT}$`), m => Math.round(parseFloat(m[1]) * 60)],
    // 2, 1.5 (hours)
    [new RegExp(`^${NUM}$`), m => Math.round(parseFloat(m[1]) * 60)]
  ];

  // Returns minutes (0 for an empty field), or null when the input is not understood or too large.
  function parseTime(input) {
    const str = String(input ?? '').trim().toLowerCase().replace(/,/g, '.').replace(/\s+/g, ' ');
    if (str === '') return 0;
    for (const [re, toMinutes] of patterns) {
      const m = str.match(re);
      if (!m) continue;
      const minutes = toMinutes(m);
      if (minutes === null || !Number.isFinite(minutes) || minutes < 0 || minutes > MAX_MINUTES) return null;
      return minutes;
    }
    return null;
  }

  // 40 -> "0:40", 90 -> "1:30", 120 -> "2:00"
  function formatClock(minutes) {
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
  }

  const api = { parseTime, formatClock, MAX_MINUTES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JatlTime = api;
})(typeof window !== 'undefined' ? window : globalThis);
