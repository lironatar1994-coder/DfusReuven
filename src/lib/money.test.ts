import { strict as assert } from "node:assert";
import { test } from "node:test";
import { agorot, formatIls, roundToShekel, shekels, vatBpAt, withVat } from "./money.ts";

test("shekels converts without floating point drift", () => {
  assert.equal(shekels(240), 24000);
  assert.equal(shekels(190), 19000);
  // 0.1 + 0.2 territory: these are the values that expose a float.
  assert.equal(shekels(0.1) + shekels(0.2), shekels(0.3));
  assert.equal(shekels(1.15), 115);
});

test("agorot rejects anything that is not a safe integer", () => {
  assert.throws(() => agorot(1.5));
  assert.throws(() => agorot(Number.MAX_SAFE_INTEGER + 2));
  assert.throws(() => agorot(NaN));
});

test("VAT is resolved by date, not by constant", () => {
  assert.equal(vatBpAt("2024-06-01"), 1700);
  assert.equal(vatBpAt("2026-08-07"), 1800);
  // Boundaries land on the new rate the day it takes effect, not the day after.
  assert.equal(vatBpAt("2024-12-31"), 1700);
  assert.equal(vatBpAt("2025-01-01"), 1800);
  // A full ISO timestamp must resolve the same as a bare date.
  assert.equal(vatBpAt("2025-01-01T00:00:00.000Z"), 1800);
});

test("VAT is computed on the net and the gross is derived from it", () => {
  const result = withVat(shekels(240), "2026-08-07");
  assert.equal(result.netAgorot, 24000);
  assert.equal(result.vatBp, 1800);
  assert.equal(result.vatAgorot, 4320); // 240 * 0.18 = 43.20
  assert.equal(result.grossAgorot, 28320);
  // The parts must always reconstruct the whole exactly.
  assert.equal(result.netAgorot + result.vatAgorot, result.grossAgorot);
});

test("VAT rounds half-up at the agora, and still reconciles", () => {
  // 1 agora of net: 18% is 0.18 of an agora, which must not vanish or double.
  const tiny = withVat(agorot(1), "2026-08-07");
  assert.equal(tiny.vatAgorot, 0);
  assert.equal(tiny.grossAgorot, 1);

  // Pick a net whose VAT lands on a .5 boundary: 25 agorot * 0.18 = 4.5
  const half = withVat(agorot(25), "2026-08-07");
  assert.equal(half.vatAgorot, 5);
  assert.equal(half.netAgorot + half.vatAgorot, half.grossAgorot);
});

test("roundToShekel goes to whole shekels", () => {
  assert.equal(roundToShekel(agorot(24049)), 24000);
  assert.equal(roundToShekel(agorot(24050)), 24100);
  assert.equal(roundToShekel(agorot(24000)), 24000);
});

test("formatting drops noise agorot but never hides real ones", () => {
  assert.match(formatIls(shekels(240)), /240/);
  assert.doesNotMatch(formatIls(shekels(240)), /\.00/);
  // A VAT line is not a whole shekel and must keep its agorot.
  assert.match(formatIls(agorot(4320)), /43\.2/);
});
