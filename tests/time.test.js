// Tests for time.js: every input form JATL accepts, and the ones it must refuse.
// Run: node --test tests/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTime, formatClock } = require('../time.js');

const accepted = {
  '': 0, '   ': 0,
  // hours:minutes
  '1:30': 90, '0:40': 40, '8:05': 485, '0:5': 5,
  // bare number = hours
  '2': 120, '1.5': 90, '1,5': 90, '0.25': 15, '8': 480,
  // minutes
  '90m': 90, '40min': 40, '40 min': 40, '40MIN': 40, '40mins': 40, '40 minuten': 40, '1 minuut': 1, '45 m': 45,
  // hours with unit
  '2u': 120, '2 uur': 120, '1.5u': 90, '1,5 uur': 90, '2h': 120, '2 hr': 120, '3 uren': 180,
  // hours + minutes
  '1u30': 90, '1u30m': 90, '1u 30': 90, '1h30': 90, '1h30m': 90, '1 uur 30 min': 90, '1 uur 30 minuten': 90, '0u45': 45,
  // limits
  '24': 1440, '24:00': 1440, '1440m': 1440
};

for (const [input, minutes] of Object.entries(accepted)) {
  test(`accepts "${input}" as ${minutes} min`, () => assert.equal(parseTime(input), minutes));
}

const refused = [
  '40mn', 'abc', '1:75', '1u75', '-1', '-1:00', '1..5', '1:30:00', '2 dagen', 'u', 'min', '1.5m', '40 min extra',
  // more than a day
  '25', '40', '24:01', '1441m', '30u'
];

for (const input of refused) {
  test(`refuses "${input}"`, () => assert.equal(parseTime(input), null));
}

test('the bug of 2026-11-27: "40min" is 40 minutes, not 40 hours', () => {
  assert.equal(parseTime('40min'), 40);
});

test('formatClock', () => {
  assert.equal(formatClock(40), '0:40');
  assert.equal(formatClock(90), '1:30');
  assert.equal(formatClock(120), '2:00');
  assert.equal(formatClock(1440), '24:00');
});
