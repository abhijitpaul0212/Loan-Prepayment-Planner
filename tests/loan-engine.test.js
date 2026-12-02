import test from "node:test";
import assert from "node:assert/strict";
import { createFreshDefaultState } from "../src/state.js";
import { calcEmi, simulate } from "../src/core/loan-engine.js";

test("fresh state has no sample scenario", () => {
  const state = createFreshDefaultState();
  assert.equal(state.principal, "");
  assert.equal(state.tenureYears, "");
  assert.equal(state.roiResets.length, 0);
  assert.deepEqual(state.overrides, {});
});

test("EMI calculation returns a positive amount for a valid loan", () => {
  const emi = calcEmi(1_000_000, 8.5, 240);
  assert.ok(emi > 0);
  assert.ok(Number.isFinite(emi));
});

test("empty loan inputs produce an empty ledger", () => {
  const result = simulate(createFreshDefaultState());
  assert.equal(result.rows.length, 0);
  assert.equal(result.finalPrin, 0);
});

test("a basic loan simulation produces amortization rows", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 1_000_000,
    tenureYears: 1,
    startYear: 2026,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: true
  });
  const result = simulate(state);
  assert.equal(result.rows.length, 12);
  assert.ok(result.initialEmi > 0);
  assert.ok(result.totalInterest > 0);
});
