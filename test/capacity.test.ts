import assert from "node:assert/strict";
import { test } from "node:test";
import { monthlyCapacity, renderCapacity } from "../src/capacity.ts";
import type { HoursDocument } from "../src/types.ts";

const document: HoursDocument = {
  version: 1,
  source: { kind: "vault", path: "Work/Example.hours" },
  directives: [{ line: 1, name: "start", value: "2026-11-09" }],
  entries: [
    { line: 3, date: "2026-11-10", hours: 100, description: "Implementation" },
    { line: 4, date: "2026-11-20", hours: 20, description: "Review" },
    { line: 5, date: "2026-12-01", hours: 8, description: "Next month" },
  ],
};

test("monthly capacity counts weekdays inclusively from the project start", () => {
  const capacity = monthlyCapacity(document, "2026-11", 8);
  assert.deepEqual(capacity, {
    interval: "2026-11",
    startDate: "2026-11-09",
    weekdays: 16,
    hoursPerDay: 8,
    allowedHours: 128,
    recordedHours: 120,
    balanceHours: 8,
  });
  assert.equal(renderCapacity(capacity, false), "You can add 8 extra hours.");
  assert.equal(renderCapacity(capacity, true), "\u001b[32mYou can add 8 extra hours.\u001b[39m");
});

test("monthly capacity reports overage in red and gives pre-start months no allowance", () => {
  const over = monthlyCapacity(
    {
      ...document,
      entries: [{ line: 3, date: "2026-11-10", hours: 130, description: "Implementation" }],
    },
    "2026-11",
    8,
  );
  assert.equal(renderCapacity(over, true), "\u001b[31mYou have 2 extra hours.\u001b[39m");

  const beforeStart = monthlyCapacity(document, "2026-10", 8);
  assert.equal(beforeStart.allowedHours, 0);
  assert.equal(beforeStart.weekdays, 0);
});

test("monthly capacity rejects malformed and impossible project start dates", () => {
  for (const start of ["09.11.2026", "2026-02-30"]) {
    assert.throws(
      () =>
        monthlyCapacity(
          { ...document, directives: [{ line: 1, name: "start", value: start }] },
          "2026-11",
          8,
        ),
      /@start must/,
    );
  }
});
