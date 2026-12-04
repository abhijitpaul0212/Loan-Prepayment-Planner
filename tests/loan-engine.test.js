import test from "node:test";
import assert from "node:assert/strict";
import { createFreshDefaultState } from "../src/state.js";
import { calcEmi, simulate } from "../src/core/loan-engine.js";

test("fresh state has no sample scenario", () => {
  const state = createFreshDefaultState();
  assert.equal(state.principal, "");
  assert.equal(state.tenureYears, "");
  assert.equal(state.depositDay, "");
  assert.equal(state.emiDay, "");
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


test("multiple eligible tranches sweep in the same month", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 1_000_000,
    tenureYears: 10,
    startYear: 2026,
    startMonth: 1,
    initialRate: 8,
    initialOdBalance: 350_000,
    minOdBuffer: 50_000,
    trancheSize: 100_000,
    maxTranches: 0,
    autoCalcEmi: true,
    restructureMode: "reduce_emi"
  });
  const result = simulate(state);
  assert.equal(result.trancheEvents.filter(event => event.month === 1).length, 3);
  assert.equal(result.trancheEvents.filter(event => event.month === 1).reduce((sum, event) => sum + event.sweptAmt, 0), 300_000);
  assert.equal(result.rows[0].odBalance, 50_000);
});

test("maximum tranche count still limits same-month sweeps", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 1_000_000,
    tenureYears: 10,
    startYear: 2026,
    startMonth: 1,
    initialRate: 8,
    initialOdBalance: 350_000,
    minOdBuffer: 50_000,
    trancheSize: 100_000,
    maxTranches: 2,
    autoCalcEmi: true,
    restructureMode: "reduce_emi"
  });
  const result = simulate(state);
  assert.equal(result.trancheEvents.filter(event => event.month === 1).length, 2);
  assert.equal(result.rows[0].odBalance, 150_000);
});


test("blank day inputs use day 1 deposits and day 5 EMI defaults", () => {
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
  assert.equal(result.rows[0].depositDay, 1);
  assert.equal(result.rows[0].emiDay, 5);
});

test("earlier OD deposits reduce daily interest from the selected deposit date", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 1_000_000,
    tenureYears: 1,
    startYear: 2026,
    startMonth: 1,
    initialRate: 12,
    autoCalcEmi: false,
    customEmi: 10_000,
    baseOdDeposit: 100_000,
    odVariance: 0,
    adhocDrag: 0,
    trancheSize: 0,
    depositDay: 1,
    emiDay: 5,
    odOffsetMode: "offset_interest"
  });
  const early = simulate(base);
  const late = simulate({ ...base, depositDay: 6 });
  assert.ok(early.rows[0].interest < late.rows[0].interest);
  assert.equal(early.rows[0].deposit, 100_000);
  assert.equal(late.rows[0].deposit, 100_000);
});

test("earlier EMI dates reduce interest by amortizing principal sooner", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 1_000_000,
    tenureYears: 1,
    startYear: 2026,
    startMonth: 1,
    initialRate: 12,
    autoCalcEmi: false,
    customEmi: 20_000,
    depositDay: 1,
    baseOdDeposit: 0,
    trancheSize: 0,
    odOffsetMode: "separate_pool"
  });
  const early = simulate({ ...base, emiDay: 5 });
  const late = simulate({ ...base, emiDay: 15 });
  assert.ok(early.rows[0].interest < late.rows[0].interest);
});

test("actual/actual daily accrual uses 365 or 366 days and clamps day 31", () => {
  function februaryState(year) {
    const state = createFreshDefaultState();
    Object.assign(state, {
      principal: 1_000_000,
      tenureYears: 1,
      startYear: year,
      startMonth: 2,
      initialRate: 10,
      autoCalcEmi: false,
      customEmi: 1,
      depositDay: 31,
      emiDay: 31,
      odOffsetMode: "separate_pool"
    });
    return state;
  }
  const normal = simulate(februaryState(2023)).rows[0];
  const leap = simulate(februaryState(2024)).rows[0];
  assert.equal(normal.daysInMonth, 28);
  assert.equal(normal.depositDay, 28);
  assert.equal(normal.emiDay, 28);
  assert.equal(leap.daysInMonth, 29);
  assert.equal(leap.depositDay, 29);
  assert.equal(leap.emiDay, 29);
  assert.ok(Math.abs(normal.interest - (1_000_000 * 0.10 * 28 / 365)) < 0.01);
  assert.ok(Math.abs(leap.interest - (1_000_000 * 0.10 * 29 / 366)) < 0.01);
});


test("ledger reconciles monthly interest accrued, interest paid, and carried interest", () => {
  const state = createFreshDefaultState();
  Object.assign(state, { principal: 1_000_000, tenureYears: 1, startYear: 2028, startMonth: 1, initialRate: 8.5, autoCalcEmi: false, customEmi: 20_000, initialOdBalance: 0, baseOdDeposit: 0, trancheSize: 0, depositDay: 1, emiDay: 5 });
  const result = simulate(state);
  const jan = result.rows[0];
  assert.ok(jan.interest > jan.interestPaid);
  assert.ok(jan.closingAccruedInterest > 0);
  assert.ok(Math.abs(jan.openingAccruedInterest + jan.interest - jan.interestPaid - jan.closingAccruedInterest) < 1e-6);
  assert.ok(Math.abs(jan.emiPaid - jan.interestPaid - jan.prinAmortized) < 1e-6);
  assert.ok(Math.abs(result.rows[1].openingAccruedInterest - jan.closingAccruedInterest) < 1e-6);
});


test("initial OD accounting modes do not double-count opening funds", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 1_000_000, tenureYears: 1, startYear: 2026, startMonth: 1,
    initialRate: 12, autoCalcEmi: false, customEmi: 20_000,
    initialOdBalance: 200_000, baseOdDeposit: 0, trancheSize: 100_000,
    odOffsetMode: "offset_interest"
  });
  const offsetOnly = simulate({ ...base, initialOdAccountingMode: "offset_only" });
  const offsetOnlyWithoutSweep = simulate({ ...base, trancheSize: 0, initialOdAccountingMode: "offset_only" });
  const netDisbursement = simulate({ ...base, initialOdAccountingMode: "net_disbursement" });
  assert.equal(offsetOnly.initPrin, 1_000_000);
  assert.equal(offsetOnlyWithoutSweep.rows[0].odBalance, 200_000);
  assert.equal(offsetOnly.rows[0].odBalance, 0);
  assert.equal(netDisbursement.initPrin, 800_000);
  assert.equal(netDisbursement.rows[0].odBalance, 0);
  assert.ok(Math.abs(offsetOnly.rows[0].interest - netDisbursement.rows[0].interest) < 1e-6);
  assert.equal(netDisbursement.totalOdDeposited, 200_000);
  assert.equal(offsetOnly.trancheCount, 2);
  assert.equal(netDisbursement.trancheCount, 0);
  // The offset-only path performs a tranche and may restructure EMI, while
  // net-disbursement starts with the reduced principal and has no opening sweep.
});

test("legacy initial OD checkbox state migrates to net-disbursement semantics in engine", () => {
  const state = createFreshDefaultState();
  delete state.initialOdAccountingMode; // Simulate a snapshot created before the new field existed.
  Object.assign(state, {
    principal: 1_000_000, tenureYears: 1, startYear: 2026, startMonth: 1,
    initialRate: 10, initialOdBalance: 100_000,
    deductInitialOdFromPrincipal: true, odOffsetMode: "offset_interest"
  });
  const result = simulate(state);
  assert.equal(result.initPrin, 900_000);
  assert.equal(result.rows[0].odBalance, 0);
});

test("EMI step-up persists in both ROI reset modes when scheduled EMI cannot cover interest", () => {
  for (const roiResetMode of ["keep_emi_adjust_tenure", "recalc_emi"]) {
    const state = createFreshDefaultState();
    Object.assign(state, {
      principal: 1_000_000, tenureYears: 1, startYear: 2026, startMonth: 1,
      initialRate: 30, autoCalcEmi: false, customEmi: 1,
      roiResetMode, odOffsetMode: "separate_pool", trancheSize: 0,
      baseOdDeposit: 0, emiDay: 5
    });
    const result = simulate(state);
    assert.ok(result.rows[0].emiPaid > result.rows[0].interestPaid);
    assert.ok(result.finalEmi > 1);
    assert.ok(result.rows[0].prinAmortized > 0);
  }
});

test("baseline interest equals modeled interest when no OD, rate reset, or sweep changes apply", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 1_000_000, tenureYears: 5, startYear: 2028, startMonth: 1,
    initialRate: 8.5, autoCalcEmi: true, initialOdBalance: 0,
    baseOdDeposit: 0, trancheSize: 0, odOffsetMode: "separate_pool"
  });
  const result = simulate(state);
  assert.ok(Math.abs(result.totalInterest - result.baseTotalInterest) < 1e-6);
  assert.equal(result.interestSaved, 0);
});

test("baseline remains unchanged by ROI resets and savings use accrued-interest totals", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 1_000_000, tenureYears: 5, startYear: 2028, startMonth: 1,
    initialRate: 8.5, autoCalcEmi: true, initialOdBalance: 0,
    baseOdDeposit: 0, trancheSize: 0, odOffsetMode: "separate_pool",
    roiResets: [{ id: 1, monthIndex: 7, newRate: 9.5, note: "test hike" }]
  });
  const baseline = simulate({ ...state, roiResets: [] });
  const reset = simulate(state);
  assert.equal(reset.baseTotalInterest, baseline.baseTotalInterest);
  assert.ok(Math.abs(reset.interestSaved - Math.max(0, reset.baseTotalInterest - reset.totalInterest)) < 1e-6);
});
