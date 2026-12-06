import test from "node:test";
import assert from "node:assert/strict";
import { createFreshDefaultState } from "../src/state.js";
import { calcDateAwareEmi, calcEmi, elapsedMonthsFromPaymentPeriods, formatElapsedYM, fmtLakhs, simulate } from "../src/core/loan-engine.js";

test("fresh state has no sample scenario", () => {
  const state = createFreshDefaultState();
  assert.equal(state.principal, "");
  assert.equal(state.tenureYears, "");
  assert.equal(state.depositDay, "");
  assert.equal(state.emiDay, "");
  assert.equal(state.roiResets.length, 0);
  assert.deepEqual(state.overrides, {});
});


test("payment periods are displayed as elapsed calendar duration, not inclusive month counts", () => {
  assert.equal(elapsedMonthsFromPaymentPeriods(2028, 1, 325), 324);
  assert.equal(formatElapsedYM(elapsedMonthsFromPaymentPeriods(2028, 1, 325)), "27y 0m");
  assert.equal(elapsedMonthsFromPaymentPeriods(2028, 1, 324), 323);
  assert.equal(formatElapsedYM(elapsedMonthsFromPaymentPeriods(2028, 1, 324)), "26y 11m");
  assert.equal(elapsedMonthsFromPaymentPeriods(2028, 12, 12), 11);
  assert.equal(formatElapsedYM(elapsedMonthsFromPaymentPeriods(2028, 12, 12)), "0y 11m");
  assert.equal(elapsedMonthsFromPaymentPeriods(2028, 1, 0), 0);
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


test("Non-OD automatic EMI follows actual/actual daily accrual and pays off on the contracted final period", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "NON_OD",
    principal: 13_500_000,
    tenureYears: 27,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: true,
    initialSavings: 0,
    monthlySavings: 0,
    prepaymentTarget: 0,
    prepaymentIntervalMonths: 0,
    savingsReserve: 0,
    emiDay: 5
  });
  const result = simulate(state);
  assert.equal(result.payoffMonths, 324);
  assert.equal(result.basePayoffMonths, 324);
  assert.equal(result.finalPrin, 0);
  assert.equal(result.finalEmi, 0);
  assert.ok(Math.abs(result.totalInterest - result.baseTotalInterest) < 1e-6);
});

test("OD automatic EMI uses the same date-aware Actual/Actual solver as Non-OD", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "OD",
    principal: 13_500_000,
    tenureYears: 27,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: true,
    initialOdBalance: 0,
    baseOdDeposit: 0,
    trancheSize: 0
  });
  const result = simulate(state);
  assert.equal(result.initialEmi, calcDateAwareEmi(13_500_000, 8.5, 324, 2028, 0, 5));
  const nonOd = simulate({ ...state, facilityType: "NON_OD" });
  assert.equal(result.initialEmi, nonOd.initialEmi);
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


test("baseline interest is independent of OD scenario payoff timing", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 13_500_000, tenureYears: 27, startYear: 2028, startMonth: 1,
    initialRate: 8.5, autoCalcEmi: true, initialOdBalance: 0,
    baseOdDeposit: 0, odVariance: 0, adhocDrag: 0, trancheSize: 0,
    depositDay: 1, emiDay: 5, odOffsetMode: "offset_interest",
    initialOdAccountingMode: "offset_only"
  });

  const noOd = simulate(base);
  const initialOdOnly = simulate({ ...base, initialOdBalance: 1_000_000 });
  const recurringOd = simulate({
    ...base, initialOdBalance: 1_000_000, baseOdDeposit: 25_000
  });

  assert.ok(initialOdOnly.payoffMonths > recurringOd.payoffMonths);
  assert.equal(initialOdOnly.baseTotalInterest, noOd.totalInterest);
  assert.equal(recurringOd.baseTotalInterest, noOd.totalInterest);
  assert.equal(initialOdOnly.baseTotalInterest, recurringOd.baseTotalInterest);
});

test("zero-interest loans amortize principal evenly without interest", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 1_200_000, tenureYears: 1, startYear: 2026, startMonth: 1,
    initialRate: 0, autoCalcEmi: true, initialOdBalance: 0,
    baseOdDeposit: 0, trancheSize: 0
  });
  const result = simulate(state);
  assert.equal(result.totalInterest, 0);
  assert.equal(result.initialEmi, 100_000);
  assert.equal(result.finalPrin, 0);
});

test("manual monthly deposit override, including zero, takes precedence over the pattern", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 2_000_000, tenureYears: 2, startYear: 2026, startMonth: 1,
    initialRate: 8, autoCalcEmi: true, baseOdDeposit: 50_000,
    odVariance: 0, adhocDrag: 0, trancheSize: 0,
    overrides: { 1: 123_456, 2: 0 }
  });
  const result = simulate(base);
  assert.equal(result.rows[0].deposit, 123_456);
  assert.equal(result.rows[1].deposit, 0);
  assert.equal(result.rows[2].deposit, 50_000);
});

test("separate savings pool does not offset daily interest before a sweep", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 2_000_000, tenureYears: 2, startYear: 2026, startMonth: 1,
    initialRate: 12, autoCalcEmi: true, initialOdBalance: 0,
    baseOdDeposit: 200_000, odVariance: 0, adhocDrag: 0,
    trancheSize: 0
  });
  const noOffset = simulate({ ...base, odOffsetMode: "separate_pool" });
  const offset = simulate({ ...base, odOffsetMode: "offset_interest" });
  const noDeposit = simulate({ ...base, baseOdDeposit: 0, odOffsetMode: "separate_pool" });
  assert.ok(Math.abs(noOffset.rows[0].interest - noDeposit.rows[0].interest) < 1e-6);
  assert.ok(offset.rows[0].interest < noOffset.rows[0].interest);
});

test("ROI reset rate increases and decreases are applied in the configured month", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 2_000_000, tenureYears: 5, startYear: 2026, startMonth: 1,
    initialRate: 8, autoCalcEmi: true, initialOdBalance: 0,
    baseOdDeposit: 0, trancheSize: 0, odOffsetMode: "separate_pool"
  });
  const hike = simulate({
    ...base,
    roiResets: [{ id: 1, monthIndex: 3, newRate: 10, note: "hike" }]
  });
  const cut = simulate({
    ...base,
    roiResets: [{ id: 1, monthIndex: 3, newRate: 6, note: "cut" }]
  });
  assert.equal(hike.rows[1].rate, 8);
  assert.equal(hike.rows[2].rate, 10);
  assert.equal(cut.rows[2].rate, 6);
  assert.ok(hike.totalInterest > cut.totalInterest);
});

test("ROI reset EMI policies remain distinct after a rate increase", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 2_000_000, tenureYears: 5, startYear: 2026, startMonth: 1,
    initialRate: 8, autoCalcEmi: true, initialOdBalance: 0,
    baseOdDeposit: 0, trancheSize: 0,
    roiResets: [{ id: 1, monthIndex: 3, newRate: 12 }]
  });
  const keep = simulate({ ...base, roiResetMode: "keep_emi_adjust_tenure" });
  const recalc = simulate({ ...base, roiResetMode: "recalc_emi" });
  assert.ok(keep.finalEmi < recalc.finalEmi);
  assert.equal(keep.rows[2].rate, 12);
  assert.equal(recalc.rows[2].rate, 12);
});

test("post-tranche restructuring either reduces EMI or preserves it", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 2_000_000, tenureYears: 10, startYear: 2026, startMonth: 1,
    initialRate: 8, autoCalcEmi: true, initialOdBalance: 500_000,
    baseOdDeposit: 0, trancheSize: 200_000, minOdBuffer: 100_000,
    maxTranches: 1, odOffsetMode: "separate_pool"
  });
  const reduce = simulate({ ...base, restructureMode: "reduce_emi" });
  const compress = simulate({ ...base, restructureMode: "reduce_tenure" });
  assert.equal(reduce.rows[0].closingPrin, compress.rows[0].closingPrin);
  assert.ok(reduce.finalEmi < compress.finalEmi);
  assert.equal(compress.finalEmi, compress.initialEmi);
});

test("automatic full payoff closes the loan while retaining the configured OD buffer", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 1_000_000, tenureYears: 10, startYear: 2026, startMonth: 1,
    initialRate: 8, autoCalcEmi: true, initialOdBalance: 1_000_000,
    minOdBuffer: 100_000, trancheSize: 0, autoFullPayoff: true,
    odOffsetMode: "separate_pool"
  });
  const result = simulate(state);
  assert.equal(result.finalPrin, 0);
  assert.ok(result.finalOdBalance >= 100_000);
  assert.ok(result.finalOdBalance < 110_000);
  assert.equal(result.rows.at(-1).closingPrin, 0);
});

test("month-by-month principal and accrued-interest ledgers reconcile through tranche sweeps", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 3_000_000, tenureYears: 5, startYear: 2028, startMonth: 1,
    initialRate: 9, autoCalcEmi: false, customEmi: 75_000,
    initialOdBalance: 0, baseOdDeposit: 100_000, odVariance: 0,
    adhocDrag: 0, trancheSize: 250_000, minOdBuffer: 50_000,
    maxTranches: 3, restructureMode: "reduce_emi"
  });
  const result = simulate(state);
  for (const row of result.rows) {
    const swept = result.trancheEvents
      .filter(event => event.month === row.monthIndex)
      .reduce((sum, event) => sum + event.sweptAmt, 0);
    assert.ok(Math.abs(row.openingPrin - row.prinAmortized - swept - row.closingPrin) < 1e-6);
    assert.ok(Math.abs(
      row.openingAccruedInterest + row.interest -
      row.interestPaid - row.closingAccruedInterest
    ) < 1e-6);
    assert.ok(Math.abs(row.emiPaid - row.interestPaid - row.prinAmortized) < 1e-6);
  }
});

test("opening OD offset mode and separate-pool mode produce different interest without double-counting principal", () => {
  const base = createFreshDefaultState();
  Object.assign(base, {
    principal: 1_500_000, tenureYears: 3, startYear: 2026, startMonth: 1,
    initialRate: 9, autoCalcEmi: true, initialOdBalance: 300_000,
    baseOdDeposit: 0, trancheSize: 0,
    initialOdAccountingMode: "offset_only"
  });
  const offset = simulate({ ...base, odOffsetMode: "offset_interest" });
  const pool = simulate({ ...base, odOffsetMode: "separate_pool" });
  assert.equal(offset.initPrin, 1_500_000);
  assert.equal(pool.initPrin, 1_500_000);
  assert.ok(offset.rows[0].interest < pool.rows[0].interest);
  assert.equal(offset.rows[0].odBalance, 300_000);
  assert.equal(pool.rows[0].odBalance, 300_000);
});


test("scenario 4: day-10 OD deposits occur after the day-5 EMI and OD eventually fully offsets interest", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 13_500_000,
    tenureYears: 27,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: true,
    initialOdBalance: 1_000_000,
    baseOdDeposit: 25_000,
    odVariance: 0,
    adhocDrag: 0,
    trancheSize: 0,
    depositDay: 10,
    emiDay: 5,
    odOffsetMode: "offset_interest",
    initialOdAccountingMode: "offset_only"
  });

  const result = simulate(state);
  const firstMonth = result.rows[0];
  const finalMonth = result.rows.at(-1);

  // The initial OD balance offsets interest before the first EMI, but the
  // recurring deposit is credited only on the 10th, after the 5th EMI.
  assert.equal(firstMonth.deposit, 25_000);
  assert.equal(firstMonth.odBalance, 1_025_000);
  assert.ok(Math.abs(firstMonth.interest - 89_314.2703) < 1);
  assert.ok(Math.abs(firstMonth.interestPaid - 14_515) < 1);
  assert.ok(Math.abs(firstMonth.closingAccruedInterest - 74_799.243) < 1);

  // Once OD exceeds principal, offset interest reaches zero while EMI
  // continues reducing principal. The loan then closes with a smaller
  // final installment and no deposit in the payoff month.
  assert.ok(result.rows.some(row =>
    row.interest === 0 && row.closingPrin > 0 && row.odBalance >= row.closingPrin
  ));
  assert.ok(result.payoffMonths > 0 && result.payoffMonths < result.basePayoffMonths);
  assert.equal(result.finalPrin, 0);
  assert.ok(finalMonth.emiPaid > 0 && finalMonth.emiPaid <= result.initialEmi);
  assert.equal(finalMonth.deposit, 0);
  assert.equal(result.finalOdBalance, 1_000_000 + ((result.payoffMonths - 1) * 25_000));
  assert.ok(result.totalInterest < result.baseTotalInterest);
});


test("recurring OD deposit is skipped when the EMI clears the loan before deposit day", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 100_000,
    tenureYears: 1,
    startYear: 2028,
    startMonth: 1,
    initialRate: 0,
    autoCalcEmi: true,
    initialOdBalance: 0,
    baseOdDeposit: 25_000,
    odVariance: 0,
    adhocDrag: 0,
    trancheSize: 0,
    depositDay: 10,
    emiDay: 5,
    odOffsetMode: "offset_interest",
    initialOdAccountingMode: "offset_only"
  });

  const result = simulate(state);
  const payoffMonth = result.rows.at(-1);

  assert.equal(result.payoffMonths, 12);
  assert.ok(Math.abs(payoffMonth.closingPrin) < 1);
  assert.equal(payoffMonth.emiPaid, 100_000 / 12);
  assert.equal(payoffMonth.deposit, 0);
  assert.equal(result.finalOdBalance, 275_000);
  assert.equal(result.totalOdDeposited, 275_000);
});

// Full-size scenario regressions. These validate the date-aware schedule,
// compare each OD strategy to its own baseline, and avoid stale EMI outputs.
test("manual scenario 1: no OD matches the independent 27-year baseline", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 13_500_000, tenureYears: 27, startYear: 2028, startMonth: 1,
    initialRate: 8.5, autoCalcEmi: true, initialOdBalance: 0,
    baseOdDeposit: 0, odVariance: 0, adhocDrag: 0, trancheSize: 0,
    depositDay: 1, emiDay: 5, odOffsetMode: "offset_interest",
    initialOdAccountingMode: "offset_only"
  });
  const result = simulate(state);
  assert.equal(result.payoffMonths, result.basePayoffMonths);
  assert.equal(result.finalPrin, 0);
  assert.ok(Math.abs(result.totalInterest - result.baseTotalInterest) < 1);
  assert.ok(result.baseTotalInterest > 0);
});

test("manual scenario 2: ₹10 lakh opening OD with no recurring deposits", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 13_500_000, tenureYears: 27, startYear: 2028, startMonth: 1,
    initialRate: 8.5, autoCalcEmi: true, initialOdBalance: 1_000_000,
    baseOdDeposit: 0, odVariance: 0, adhocDrag: 0, trancheSize: 0,
    depositDay: 1, emiDay: 5, odOffsetMode: "offset_interest",
    initialOdAccountingMode: "offset_only"
  });
  const result = simulate(state);
  assert.ok(result.payoffMonths > 0 && result.payoffMonths < result.basePayoffMonths);
  assert.equal(result.finalPrin, 0);
  assert.equal(result.finalOdBalance, 1_000_000);
  assert.ok(result.totalInterest < result.baseTotalInterest);
  assert.ok(result.baseTotalInterest > 0);
});

test("manual scenario 3: ₹10 lakh opening OD plus ₹25,000 monthly deposits on day 1", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 13_500_000, tenureYears: 27, startYear: 2028, startMonth: 1,
    initialRate: 8.5, autoCalcEmi: true, initialOdBalance: 1_000_000,
    baseOdDeposit: 25_000, odVariance: 0, adhocDrag: 0, trancheSize: 0,
    depositDay: 1, emiDay: 5, odOffsetMode: "offset_interest",
    initialOdAccountingMode: "offset_only"
  });
  const result = simulate(state);
  const firstMonth = result.rows[0];
  const finalMonth = result.rows.at(-1);

  assert.equal(result.payoffMonths, 206);
  assert.equal(result.finalPrin, 0);

  // A day-1 deposit is credited before the day-5 EMI, including in the
  // payoff month. Lock the first-month ledger and final-month timing.
  assert.equal(firstMonth.deposit, 25_000);
  assert.equal(firstMonth.odBalance, 1_025_000);
  assert.ok(Math.abs(firstMonth.interest - 89_261.8409) < 1);
  assert.ok(Math.abs(firstMonth.interestPaid - 14_485.9973) < 1);
  assert.ok(Math.abs(firstMonth.closingAccruedInterest - 74_775.8437) < 1);
  assert.equal(finalMonth.deposit, 25_000);
  assert.ok(finalMonth.emiPaid > 0 && finalMonth.emiPaid <= result.initialEmi);
  assert.equal(result.finalOdBalance, 1_000_000 + (result.payoffMonths * 25_000));
  assert.ok(result.totalInterest < result.baseTotalInterest);
  assert.ok(Math.abs(result.baseTotalInterest - 20_200_000) < 150_000);
});

// Scenario A is Scenario 4 with the three manually tested annual rate resets.
// It also covers the PR #9 rule: the payoff-month day-10 deposit must not post
// after the day-5 EMI has cleared the loan.
test("manual scenario A: day-10 OD deposits, ROI resets, and no post-payoff deposit", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 13_500_000, tenureYears: 27, startYear: 2028, startMonth: 1,
    initialRate: 8.5, autoCalcEmi: true, initialOdBalance: 1_000_000,
    baseOdDeposit: 25_000, odVariance: 0, adhocDrag: 0, trancheSize: 0,
    depositDay: 10, emiDay: 5, odOffsetMode: "offset_interest",
    initialOdAccountingMode: "offset_only",
    roiResets: [
      { id: 1, monthIndex: 7, newRate: 9.5, note: "July 2028 reset" },
      { id: 2, monthIndex: 19, newRate: 7.5, note: "July 2029 reset" },
      { id: 3, monthIndex: 31, newRate: 8.25, note: "July 2030 reset" }
    ]
  });
  const result = simulate(state);
  const finalMonth = result.rows.at(-1);
  assert.ok(result.payoffMonths > 0 && result.payoffMonths < result.basePayoffMonths);
  assert.equal(result.finalPrin, 0);
  assert.equal(result.rows[0].rate, 8.5);
  assert.equal(result.rows[6].rate, 9.5);
  assert.equal(result.rows[18].rate, 7.5);
  assert.equal(result.rows[30].rate, 8.25);
  assert.equal(result.rows[0].deposit, 25_000);
  assert.ok(Math.abs(result.rows[0].interest - 89_314.2703) < 1);
  assert.equal(finalMonth.deposit, 0);
  assert.equal(result.finalOdBalance, 1_000_000 + ((result.payoffMonths - 1) * 25_000));
  assert.ok(result.totalInterest < result.baseTotalInterest);
  assert.ok(Math.abs(result.baseTotalInterest - 20_200_000) < 150_000);
});


test("manual EMI is used by both the OD scenario and independent baseline", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 12_000_000, tenureYears: 25, startYear: 2028, startMonth: 1,
    initialRate: 8.4, autoCalcEmi: false, customEmi: 100_000,
    initialOdBalance: 0, baseOdDeposit: 0, odVariance: 0, adhocDrag: 0,
    trancheSize: 0, depositDay: 10, emiDay: 5, odOffsetMode: "separate_pool",
    initialOdAccountingMode: "offset_only"
  });
  const result = simulate(state);
  assert.equal(result.initialEmi, 100_000);
  assert.equal(result.payoffMonths, result.basePayoffMonths);
  assert.equal(result.monthsSaved, 0);
  assert.ok(Math.abs(result.totalInterest - result.baseTotalInterest) < 1);
});

test("comprehensive practical scenario exercises resets, overrides, OD pool, tranches, restructuring and auto-close", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    principal: 12_000_000, tenureYears: 25, startYear: 2028, startMonth: 1,
    initialRate: 8.4, autoCalcEmi: false, customEmi: 100_000,
    initialOdBalance: 1_200_000, baseOdDeposit: 75_000,
    odVariance: 20_000, adhocDrag: 10_000,
    depositDay: 10, emiDay: 5, odOffsetMode: "separate_pool",
    initialOdAccountingMode: "offset_only",
    trancheSize: 1_500_000, minOdBuffer: 500_000, maxTranches: 3,
    restructureMode: "reduce_emi", autoFullPayoff: true,
    roiResetMode: "recalc_emi",
    roiResets: [
      { id: 1, monthIndex: 7, newRate: 9.0, note: "Jul 2028" },
      { id: 2, monthIndex: 19, newRate: 8.25, note: "Jul 2029" },
      { id: 3, monthIndex: 31, newRate: 8.75, note: "Jul 2030" },
      { id: 4, monthIndex: 49, newRate: 8.0, note: "Jan 2032" }
    ],
    overrides: { 12: 200_000, 24: 0, 36: 150_000, 60: 0 }
  });
  const result = simulate(state);
  assert.ok(result.rows.length > 0);
  assert.equal(result.rows[0].rate, 8.4);
  assert.equal(result.rows[6].rate, 9.0);
  assert.equal(result.rows[18].rate, 8.25);
  assert.equal(result.rows[30].rate, 8.75);
  assert.equal(result.rows[48].rate, 8.0);
  assert.ok(result.trancheCount <= 3);
  assert.ok(result.trancheEvents.length <= 3);
  assert.ok(result.rows.some(row => row.isTrancheRow));
  assert.equal(result.finalPrin, 0);
  assert.ok(result.finalOdBalance >= 0);
  assert.ok(result.rows.every(row => row.closingPrin >= 0 && row.odBalance >= 0));
});

test("amount formatter switches from lakh to crore at one crore", () => {
  assert.equal(fmtLakhs(12_000_000), "₹1.20 Cr");
  assert.equal(fmtLakhs(1_200_000), "₹12.00L");
});


test("Non-OD savings trigger a single month-end prepayment when target and interval coincide", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "NON_OD",
    principal: 120_000,
    tenureYears: 1,
    startYear: 2028,
    startMonth: 1,
    initialRate: 0,
    autoCalcEmi: true,
    initialSavings: 0,
    monthlySavings: 25_000,
    savingsStartMonth: 1,
    savingsVariance: 0,
    prepaymentTarget: 50_000,
    prepaymentIntervalMonths: 2,
    savingsReserve: 10_000,
    maxPrepayments: 1,
    restructureMode: "reduce_emi",
    roiResetMode: "keep_emi_adjust_tenure"
  });
  const result = simulate(state);
  assert.equal(result.trancheEvents.length, 1);
  assert.equal(result.trancheEvents[0].month, 2);
  assert.equal(result.trancheEvents[0].sweptAmt, 40_000);
  assert.equal(result.trancheEvents[0].newPrin, 60_000);
  assert.equal(result.trancheEvents[0].odAfter, 10_000);
  assert.equal(result.rows[1].deposit, 25_000);
  assert.equal(result.rows[1].odBalance, 10_000);
  assert.equal(result.rows[1].closingPrin, 60_000);
});

test("Non-OD savings do not offset interest before month-end principal prepayment", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "NON_OD",
    principal: 1_000_000,
    tenureYears: 10,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: true,
    initialSavings: 500_000,
    monthlySavings: 0,
    savingsStartMonth: 1,
    prepaymentTarget: 500_000,
    prepaymentIntervalMonths: 0,
    savingsReserve: 0,
    restructureMode: "reduce_emi"
  });
  const result = simulate(state);
  assert.ok(result.rows[0].interest > 6_000);
  assert.equal(result.rows[0].deposit, 0);
  assert.ok(result.rows[0].closingPrin < 500_000);
  assert.equal(result.rows[0].odBalance, 0);
  assert.ok(result.totalInterest < result.baseTotalInterest);
});

test("Non-OD periodic trigger sweeps available savings and preserves reserve after payoff", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "NON_OD",
    principal: 100_000,
    tenureYears: 1,
    startYear: 2028,
    startMonth: 1,
    initialRate: 0,
    autoCalcEmi: true,
    initialSavings: 80_000,
    monthlySavings: 25_000,
    savingsStartMonth: 1,
    prepaymentTarget: 0,
    prepaymentIntervalMonths: 1,
    savingsReserve: 10_000,
    restructureMode: "reduce_emi"
  });
  const result = simulate(state);
  assert.equal(result.finalPrin, 0);
  assert.ok(result.finalOdBalance >= 10_000);
  assert.ok(Math.abs(result.finalOdBalance - 13_333.333333) < 1);
});


// Focused Non-OD regression matrix: trigger policies, savings inputs, limits,
// restructuring, rate changes, payoff boundaries, and retained savings.
function nonOdState(overrides = {}) {
  const state = createFreshDefaultState();
  return Object.assign(state, {
    facilityType: "NON_OD", principal: 1_000_000, tenureYears: 5,
    startYear: 2028, startMonth: 1, initialRate: 0,
    autoCalcEmi: true, initialSavings: 0, monthlySavings: 0,
    savingsStartMonth: 1, savingsVariance: 0, prepaymentTarget: 0,
    prepaymentIntervalMonths: 0, savingsReserve: 0, maxPrepayments: 0,
    restructureMode: "reduce_emi", roiResetMode: "keep_emi_adjust_tenure",
    emiDay: 5, savingsOverrides: {}, roiResets: [],
    ...overrides
  });
}

test("Non-OD target-only trigger sweeps at month-end and leaves the reserve untouched", () => {
  const result = simulate(nonOdState({
    principal: 500_000, tenureYears: 2, initialSavings: 20_000,
    monthlySavings: 30_000, prepaymentTarget: 50_000,
    savingsReserve: 10_000
  }));
  assert.ok(result.trancheEvents.length > 1);
  assert.equal(result.trancheEvents[0].month, 1);
  assert.equal(result.trancheEvents[0].sweptAmt, 40_000);
  assert.equal(result.trancheEvents[0].odAfter, 10_000);
});

test("Non-OD interval-only trigger sweeps even when target is disabled", () => {
  const result = simulate(nonOdState({
    principal: 500_000, tenureYears: 2, monthlySavings: 20_000,
    prepaymentTarget: 0, prepaymentIntervalMonths: 2,
    savingsReserve: 5_000
  }));
  assert.ok(result.trancheEvents.length > 1);
  assert.equal(result.trancheEvents[0].month, 2);
  assert.equal(result.trancheEvents[0].sweptAmt, 35_000);
  assert.equal(result.trancheEvents[0].odAfter, 5_000);
});

test("Non-OD target and interval due together produce one sweep and later target cycles repeat", () => {
  const result = simulate(nonOdState({
    principal: 900_000, tenureYears: 5, monthlySavings: 50_000,
    prepaymentTarget: 100_000, prepaymentIntervalMonths: 2,
    savingsReserve: 0
  }));
  assert.deepEqual(result.trancheEvents.slice(0, 3).map(e => e.month), [2, 4, 6]);
  assert.ok(result.trancheEvents.length >= 3);
  assert.equal(new Set(result.trancheEvents.map(e => e.month)).size, result.trancheEvents.length);
});

test("Non-OD savings overrides, explicit zero, variable savings and start month are respected", () => {
  const result = simulate(nonOdState({
    principal: 5_000_000, tenureYears: 2, monthlySavings: 10_000,
    savingsVariance: 5_000, savingsStartMonth: 3,
    prepaymentIntervalMonths: 1, savingsReserve: 99_000_000,
    savingsOverrides: { 3: 123_456, 4: 0 }
  }));
  assert.equal(result.rows[0].deposit, 0);
  assert.equal(result.rows[1].deposit, 0);
  assert.equal(result.rows[2].deposit, 123_456);
  assert.equal(result.rows[3].deposit, 0);
  assert.notEqual(result.rows[4].deposit, result.rows[5].deposit);
  assert.equal(result.totalOdDeposited, 123_456 + result.rows.slice(4).reduce((s, r) => s + r.deposit, 0));
});

test("Non-OD maximum prepayment count caps repeated sweeps while preserving reserve", () => {
  const result = simulate(nonOdState({
    principal: 2_000_000, tenureYears: 5, monthlySavings: 50_000,
    prepaymentTarget: 50_000, savingsReserve: 20_000,
    maxPrepayments: 2
  }));
  assert.equal(result.trancheEvents.length, 2);
  assert.equal(result.trancheCount, 2);
  assert.ok(result.finalOdBalance >= 20_000);
  assert.ok(result.rows.slice(2).every(row => row.odBalance >= 20_000));
});

test("Non-OD restructuring supports both reduced EMI and reduced tenure", () => {
  const base = nonOdState({
    principal: 2_000_000, tenureYears: 10, initialRate: 8,
    monthlySavings: 300_000, prepaymentTarget: 300_000,
    prepaymentIntervalMonths: 0, savingsReserve: 0
  });
  const reduceEmi = simulate({ ...base, restructureMode: "reduce_emi" });
  const reduceTenure = simulate({ ...base, restructureMode: "reduce_tenure" });
  assert.equal(reduceEmi.rows[0].closingPrin, reduceTenure.rows[0].closingPrin);
  assert.ok(reduceEmi.rows[0].isTrancheRow);
  assert.ok(reduceEmi.rows[0].actionText.includes("EMI"));
  assert.ok(reduceEmi.rows[0].emiPaid > 0);
  assert.ok(reduceEmi.rows[1].emiPaid < reduceTenure.rows[1].emiPaid);
  assert.equal(reduceTenure.rows[1].emiPaid, reduceTenure.initialEmi);
  assert.ok(reduceTenure.payoffMonths <= reduceEmi.payoffMonths);
});

test("Non-OD ROI resets apply with manual EMI and preserve the selected reset EMI policy", () => {
  const base = nonOdState({
    principal: 2_000_000, tenureYears: 5, initialRate: 8,
    autoCalcEmi: false, customEmi: 35_000,
    monthlySavings: 0, prepaymentTarget: 0,
    roiResets: [{ id: 1, monthIndex: 3, newRate: 11, note: "repricing" }]
  });
  const keep = simulate({ ...base, roiResetMode: "keep_emi_adjust_tenure" });
  const recalc = simulate({ ...base, roiResetMode: "recalc_emi" });
  assert.equal(keep.initialEmi, 35_000);
  assert.equal(recalc.initialEmi, 35_000);
  assert.equal(keep.rows[2].rate, 11);
  assert.equal(recalc.rows[2].rate, 11);
  assert.ok(recalc.rows[2].emiPaid > keep.rows[2].emiPaid);
});

test("Non-OD payoff retains savings reserve and stops all later planned deposits", () => {
  const result = simulate(nonOdState({
    principal: 100_000, tenureYears: 1, initialSavings: 75_000,
    monthlySavings: 40_000, prepaymentTarget: 0,
    prepaymentIntervalMonths: 0, savingsReserve: 25_000,
    autoCalcEmi: false, customEmi: 200_000
  }));
  assert.equal(result.finalPrin, 0);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].deposit, 0);
  assert.equal(result.finalOdBalance, 75_000);
  assert.equal(result.totalOdDeposited, 75_000);
});

test("Non-OD mode ignores OD-only inputs and leaves OD simulation calculations independent", () => {
  const state = nonOdState({
    principal: 1_500_000, tenureYears: 4, initialRate: 9,
    initialSavings: 200_000, monthlySavings: 25_000,
    prepaymentTarget: 100_000, savingsReserve: 10_000,
    initialOdBalance: 900_000, baseOdDeposit: 800_000,
    trancheSize: 50_000, odOffsetMode: "offset_interest"
  });
  const nonOd = simulate(state);
  const nonOdWithDifferentOdInputs = simulate({
    ...state, initialOdBalance: 0, baseOdDeposit: 0, trancheSize: 0,
    odOffsetMode: "separate_pool"
  });
  assert.equal(nonOd.totalInterest, nonOdWithDifferentOdInputs.totalInterest);
  assert.equal(nonOd.finalPrin, nonOdWithDifferentOdInputs.finalPrin);
  const od = simulate({ ...state, facilityType: "OD", initialOdBalance: 0, baseOdDeposit: 0, trancheSize: 0 });
  assert.notEqual(nonOd.finalOdBalance, od.finalOdBalance);
});


test("NON_OD month-end prepayment adds a one-time next-EMI interest timing adjustment", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "NON_OD",
    principal: 1_000_000,
    tenureYears: 5,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: true,
    initialSavings: 300_000,
    monthlySavings: 0,
    savingsVariance: 0,
    prepaymentTarget: 1,
    savingsReserve: 0,
    maxPrepayments: 1,
    restructureMode: "reduce_emi",
    emiDay: 5
  });

  const result = simulate(state);
  const event = result.trancheEvents[0];
  assert.ok(event);
  assert.ok(event.nextEmiAdjustment > 0);
  assert.ok(Math.abs(result.rows[1].emiPaid - (event.newEmi + event.nextEmiAdjustment)) < 1e-6);
  // The adjustment clears only the interest timing delta; it must not become
  // a permanent increase to the restructured EMI.
  assert.ok(Math.abs(result.rows[2].emiPaid - event.newEmi) < 1e-6);
  assert.ok(Math.abs(result.rows[1].emiAdjustment - event.nextEmiAdjustment) < 1e-6);
});

test("NON_OD reports an unreached payoff instead of treating the simulation horizon as payoff", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "NON_OD",
    principal: 1_000_000,
    tenureYears: 1,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: false,
    customEmi: 1,
    monthlySavings: 0,
    initialSavings: 0,
    prepaymentTarget: 0,
    savingsReserve: 0
  });
  const result = simulate(state);
  assert.equal(result.rows.length, 132);
  assert.ok(result.finalPrin > 0);
  assert.equal(result.payoffMonths, 0);
  assert.equal(result.payoffMonthYear, "132m+");
  assert.equal(result.monthsSaved, 0);
});

test("OD tranche calculations do not receive NON_OD timing adjustments", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "OD",
    principal: 1_000_000,
    tenureYears: 10,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    initialOdBalance: 300_000,
    baseOdDeposit: 0,
    trancheSize: 100_000,
    minOdBuffer: 0,
    maxTranches: 1,
    autoCalcEmi: true
  });
  const result = simulate(state);
  assert.equal(result.trancheEvents.length, 1);
  assert.equal("nextEmiAdjustment" in result.trancheEvents[0], false);
  assert.equal("emiAdjustment" in result.rows[0], false);
});

test("NON_OD agreed 27-year savings scenario pays off by the first extended month", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "NON_OD",
    principal: 13_500_000,
    tenureYears: 27,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: true,
    initialSavings: 500_000,
    monthlySavings: 75_000,
    savingsVariance: 15_000,
    prepaymentTarget: 1_500_000,
    savingsReserve: 200_000,
    maxPrepayments: 4,
    restructureMode: "reduce_emi",
    savingsOverrides: {
      6: 150_000,
      12: 0,
      18: 200_000,
      24: 50_000
    },
    emiDay: 5
  });
  const result = simulate(state);
  assert.equal(result.trancheCount, 4);
  assert.ok(result.finalPrin <= 1e-6, `remaining principal: ${result.finalPrin}; payoff: ${result.payoffMonthYear}; tranches: ${JSON.stringify(result.trancheEvents.map(event => ({ month: event.month, sweptAmt: event.sweptAmt, newPrin: event.newPrin, newEmi: event.newEmi, nextEmiAdjustment: event.nextEmiAdjustment })))}`);
  assert.ok(result.payoffMonths > 0);
  assert.ok(result.payoffMonths > 0 && result.payoffMonths <= 324, `expected payoff by the contracted 324th payment, got ${result.payoffMonths}`);
  assert.equal(result.basePayoffMonths, 324);
  assert.equal(result.payoffElapsedMonths, result.payoffMonths - 1);
  assert.equal(result.basePayoffElapsedMonths, elapsedMonthsFromPaymentPeriods(2028, 1, result.basePayoffMonths));
  assert.equal(result.monthsSaved, Math.max(0, result.basePayoffElapsedMonths - result.payoffElapsedMonths));
  assert.equal(result.finalEmi, 0);
  assert.ok(result.finalOdBalance >= 200_000);
});


test("OD low-EMI schedule reports unreached payoff beyond the contractual horizon", () => {
  const state = createFreshDefaultState();
  Object.assign(state, {
    facilityType: "OD",
    principal: 1_000_000,
    tenureYears: 1,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: false,
    customEmi: 1,
    initialOdBalance: 0,
    baseOdDeposit: 0,
    trancheSize: 0
  });
  const result = simulate(state);
  assert.equal(result.rows.length, 132);
  assert.ok(result.finalPrin > 0);
  assert.equal(result.payoffMonths, 0);
  assert.equal(result.payoffMonthYear, "132m+");
  assert.equal(result.basePayoffMonths, 0);
  assert.equal(result.monthsSaved, 0);
});

test("OD and Non-OD auto EMI stay aligned for the same principal, rate, calendar and tenure", () => {
  const common = {
    principal: 13_500_000,
    tenureYears: 27,
    startYear: 2028,
    startMonth: 1,
    initialRate: 8.5,
    autoCalcEmi: true,
    emiDay: 31
  };
  const od = simulate({ ...createFreshDefaultState(), ...common, facilityType: "OD" });
  const nonOd = simulate({ ...createFreshDefaultState(), ...common, facilityType: "NON_OD" });
  assert.equal(od.initialEmi, nonOd.initialEmi);
  assert.ok(od.initialEmi > 0);
});
