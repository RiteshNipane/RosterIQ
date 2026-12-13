import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_RANGE, hasSeededConstraints, isValidMonth, shouldSkipWorkspaceSaveForMonthView } from "./demo-range";

test("shared demo range is Jan-Feb 2027 and defaults to January", () => {
  assert.deepEqual(DEMO_RANGE, { start: "2027-01", end: "2027-02", default: "2027-01" });
  assert.equal(hasSeededConstraints("2027-01"), true);
  assert.equal(hasSeededConstraints("2027-02"), true);
  assert.equal(hasSeededConstraints("2027-03"), false);
});

test("month validation and month-view saves are explicit", () => {
  assert.equal(isValidMonth("2027-02"), true);
  assert.equal(isValidMonth("2027-13"), false);
  assert.equal(shouldSkipWorkspaceSaveForMonthView(true), true);
  assert.equal(shouldSkipWorkspaceSaveForMonthView(false), false);
});
