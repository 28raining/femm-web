import test from "node:test";
import assert from "node:assert/strict";
import { parseCommittedNumber, parseLiveNumber } from "../src/lib/number-input.ts";

test("parseLiveNumber accepts signed floats, decimals, and scientific notation", () => {
  assert.equal(parseLiveNumber("-5"), -5);
  assert.equal(parseLiveNumber("-0.5"), -0.5);
  assert.equal(parseLiveNumber("-.25"), -0.25);
  assert.equal(parseLiveNumber("0"), 0);
  assert.equal(parseLiveNumber("0.0"), 0);
  assert.equal(parseLiveNumber("12.34"), 12.34);
  assert.equal(parseLiveNumber("-1.5e-2"), -0.015);
  assert.equal(parseLiveNumber(" +3.5E2 "), 350);
});

test("parseLiveNumber preserves incomplete negative/decimal/exponent intermediates", () => {
  assert.equal(parseLiveNumber(""), null);
  assert.equal(parseLiveNumber("-"), null);
  assert.equal(parseLiveNumber("+"), null);
  assert.equal(parseLiveNumber("."), null);
  assert.equal(parseLiveNumber("-."), null);
  assert.equal(parseLiveNumber("-0"), null);
  assert.equal(parseLiveNumber("-0."), null);
  assert.equal(parseLiveNumber("-0.0"), null);
  assert.equal(parseLiveNumber("-5."), null);
  assert.equal(parseLiveNumber("1e"), null);
  assert.equal(parseLiveNumber("1e-"), null);
  assert.equal(parseLiveNumber("abc"), null);
});

test("parseLiveNumber respects bounds without premature clamping", () => {
  assert.equal(parseLiveNumber("-5", { min: 0 }), null);
  assert.equal(parseLiveNumber("2", { min: 5, max: 50 }), null);
  assert.equal(parseLiveNumber("20", { min: 5, max: 50 }), 20);
  assert.equal(parseLiveNumber("60", { min: 5, max: 50 }), null);
});

test("parseLiveNumber integer mode", () => {
  assert.equal(parseLiveNumber("-10", { integer: true }), -10);
  assert.equal(parseLiveNumber("0", { integer: true }), 0);
  assert.equal(parseLiveNumber("-0", { integer: true }), null);
  assert.equal(parseLiveNumber("1.5", { integer: true }), null);
  assert.equal(parseLiveNumber("-", { integer: true }), null);
});

test("parseCommittedNumber commits trailing decimals, negative zero, and clamps bounds", () => {
  assert.equal(parseCommittedNumber("-5"), -5);
  assert.equal(parseCommittedNumber("-5."), -5);
  assert.equal(Object.is(parseCommittedNumber("-0"), 0), true);
  assert.equal(Object.is(parseCommittedNumber("-0.0"), 0), true);
  assert.equal(parseCommittedNumber("-5", { min: 0 }), 0);
  assert.equal(parseCommittedNumber("250", { min: 1, max: 180 }), 180);
  assert.equal(parseCommittedNumber("-3.7", { integer: true }), -4);
  assert.equal(parseCommittedNumber(""), null);
  assert.equal(parseCommittedNumber("-"), null);
  assert.equal(parseCommittedNumber("not-a-number"), null);
});
