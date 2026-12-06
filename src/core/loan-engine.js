import { MONTH_NAMES } from "../state.js";

export function numOrZero(val) {
  if (val === "" || val === null || val === undefined) return 0;
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

export function fmtINR(val) {
  const num = Math.round(Number(val) || 0);
  const sign = num < 0 ? "-" : "";
  return sign + "₹" + Math.abs(num).toLocaleString("en-IN");
}

export function fmtLakhs(val) {
  return fmtCroresOrLakhs(val);
}

export function fmtCroresOrLakhs(val) {
  const abs = Math.abs(Number(val) || 0);
  const sign = Number(val) < 0 ? "-" : "";
  if (abs >= 10000000) return sign + "₹" + (abs / 10000000).toFixed(2) + " Cr";
  return sign + "₹" + (abs / 100000).toFixed(2) + "L";
}

export function formatYM(totalMonths) {
  const m = Math.max(0, Math.round(totalMonths));
  return Math.floor(m / 12) + "y " + (m % 12) + "m (" + m + "m)";
}

// Payment-period counts are 1-based: period 1 is paid in the loan's start
// month. Convert the period's calendar month to elapsed calendar months from
// the start month, rather than presenting the inclusive period count as time.
export function elapsedMonthsFromPaymentPeriods(startYear, startMonth, paymentPeriods) {
  const periods = Math.max(0, Math.round(numOrZero(paymentPeriods)));
  if (periods === 0) return 0;
  const enteredYear = Math.round(numOrZero(startYear));
  const year = enteredYear >= 1 ? enteredYear : 2001;
  const enteredMonth = Math.round(numOrZero(startMonth));
  const monthIndex = enteredMonth >= 1 && enteredMonth <= 12 ? enteredMonth - 1 : 0;
  const startDate = new Date(Date.UTC(year, monthIndex, 1));
  const payoffDate = new Date(Date.UTC(year, monthIndex + periods - 1, 1));
  return Math.max(0,
    (payoffDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
    payoffDate.getUTCMonth() - startDate.getUTCMonth()
  );
}

export function formatElapsedYM(totalMonths) {
  const m = Math.max(0, Math.round(numOrZero(totalMonths)));
  return Math.floor(m / 12) + "y " + (m % 12) + "m";
}

export function calcEmi(prin, annualRate, months) {
  const m = Math.max(1, Math.round(months));
  const r = (Number(annualRate) || 0) / 12 / 100;
  if (prin <= 0) return 0;
  if (r === 0) return prin / m;
  const factor = Math.pow(1 + r, m);
  return prin * r * factor / (factor - 1);
}

export function monthLabel(idx, startYear, startMonth) {
  const sYear = numOrZero(startYear);
  const sMonth = numOrZero(startMonth);
  if (sYear <= 0 || sMonth < 1 || sMonth > 12) return `Month #${idx}`;
  const totalMonthsFromZero = (sMonth - 1) + (idx - 1);
  const y = sYear + Math.floor(totalMonthsFromZero / 12);
  return `${MONTH_NAMES[totalMonthsFromZero % 12]} ${y}`;
}

export function deterministicDeposit(idx, state) {
  if (Object.prototype.hasOwnProperty.call(state.overrides || {}, idx) && state.overrides[idx] !== "") {
    return Math.max(0, Number(state.overrides[idx]) || 0);
  }
  const baseDep = numOrZero(state.baseOdDeposit);
  const variance = numOrZero(state.odVariance);
  const drag = numOrZero(state.adhocDrag);
  const wave = Math.sin(idx * 0.65) * 0.7 + Math.cos(idx * 0.27) * 0.3;
  return Math.max(0, Math.round(baseDep + (wave * variance) - drag));
}

export function getEffectiveInitialPrincipal(state) {
  const rawPrin = Math.max(0, numOrZero(state.principal));
  const initOd = Math.max(0, numOrZero(state.initialOdBalance));
  if (rawPrin <= 0) return 0;
  const netDisbursement = state.initialOdAccountingMode === "net_disbursement" || (!state.initialOdAccountingMode && state.deductInitialOdFromPrincipal);
  return netDisbursement ? Math.max(0, rawPrin - initOd) : rawPrin;
}

function daysInMonth(year, monthIndex) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function daysInYear(year) {
  return new Date(Date.UTC(year, 1, 29)).getUTCDate() === 29 ? 366 : 365;
}

function configuredDay(value, fallback, monthLength) {
  const requested = Math.round(numOrZero(value)) || fallback;
  return Math.min(monthLength, Math.max(1, requested));
}

function applyEmi({ principal, accruedInterest, activeEmi, roiResetMode }) {
  let effectiveEmi = activeEmi;
  if (effectiveEmi <= accruedInterest) {
    effectiveEmi = accruedInterest + Math.max(1, principal * 0.001);
    // A payment must cover accrued interest plus at least a small principal amount
    // in both ROI reset modes. Persist the step-up until a later reset recalculates EMI.
    activeEmi = effectiveEmi;
  }
  const interestPaid = Math.min(accruedInterest, effectiveEmi);
  const principalAvailable = Math.max(0, effectiveEmi - interestPaid);
  const principalPaid = Math.min(principal, principalAvailable);
  return {
    activeEmi,
    emiPaid: interestPaid + principalPaid,
    interestPaid,
    principalPaid,
    accruedInterest: Math.max(0, accruedInterest - interestPaid)
  };
}


export function calcDateAwareEmi(principal, annualRate, months, firstYear, firstMonthIndex, emiDay, openingAccruedInterest = 0) {
  const paymentMonths = Math.max(1, Math.round(months));
  const openingPrincipal = Math.max(0, Number(principal) || 0);
  const openingAccrued = Math.max(0, Number(openingAccruedInterest) || 0);
  const rate = Math.max(0, Number(annualRate) || 0);
  if (openingPrincipal <= 0) return 0;
  if (rate === 0) return (openingPrincipal + openingAccrued) / paymentMonths;

  // Solve the payment against the exact daily-accrual calendar used by
  // simulateNonOd, rather than the nominal monthly-rate approximation.
  function remainingBalance(payment) {
    let balance = openingPrincipal;
    let accrued = openingAccrued;
    for (let offset = 0; offset < paymentMonths && balance > 0; offset++) {
      const date = new Date(Date.UTC(firstYear, firstMonthIndex + offset, 1));
      const year = date.getUTCFullYear();
      const monthLength = daysInMonth(year, date.getUTCMonth());
      const paymentDay = configuredDay(emiDay, 5, monthLength);
      const denominator = daysInYear(year);
      for (let day = 1; day <= monthLength && balance > 0; day++) {
        accrued += balance * (rate / 100) / denominator;
        if (day === paymentDay) {
          const interestPaid = Math.min(accrued, payment);
          accrued = Math.max(0, accrued - interestPaid);
          const principalPaid = Math.min(balance, Math.max(0, payment - interestPaid));
          balance = Math.max(0, balance - principalPaid);
          if (balance < 1e-8) balance = 0;
          // Measure the contractual balance immediately after the final EMI;
          // do not accrue interest for days after that payment.
          if (offset === paymentMonths - 1) return balance + accrued;
        }
      }
    }
    return balance + accrued;
  }

  let low = 0;
  let high = openingPrincipal * (1 + rate * paymentMonths / 1200) + 1;
  while (remainingBalance(high) > 0 && high < Number.MAX_SAFE_INTEGER / 2) high *= 2;
  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2;
    if (remainingBalance(mid) > 1e-10) low = mid;
    else high = mid;
  }
  return high;
}


function simulateNonOd(state) {
  const tenureMonths = Math.round(Math.max(0, numOrZero(state.tenureYears)) * 12);
  const initPrin = Math.max(0, numOrZero(state.principal));
  const initRate = Math.max(0, numOrZero(state.initialRate));
  const enteredYear = Math.round(numOrZero(state.startYear));
  const enteredMonth = Math.round(numOrZero(state.startMonth));
  const startYear = enteredYear >= 1 ? enteredYear : 2001;
  const startMonthIndex = enteredMonth >= 1 && enteredMonth <= 12 ? enteredMonth - 1 : 0;
  const requestedEmiDay = Math.round(numOrZero(state.emiDay)) || 5;
  if (initPrin <= 0 || tenureMonths <= 0) {
    return {
      rows: [], totalTenureMonths: 0, initPrin, computedBaseEmi: 0, initialEmi: 0,
      finalEmi: 0, trancheCount: 0, trancheEvents: [], totalTrancheSwept: 0,
      totalOdDeposited: Math.max(0, numOrZero(state.initialSavings)),
      finalOdBalance: Math.max(0, numOrZero(state.initialSavings)), finalPrin: initPrin,
      totalInterest: 0, baseTotalInterest: 0, interestSaved: 0, payoffMonths: 0,
      payoffMonthYear: "—", monthsSaved: 0, basePayoffMonths: tenureMonths,
      payoffElapsedMonths: 0, basePayoffElapsedMonths: 0
    };
  }
  const maxSimulationMonths = tenureMonths + 120;
  const computedBaseEmi = calcDateAwareEmi(initPrin, initRate, tenureMonths, startYear, startMonthIndex, requestedEmiDay);
  const initialEmi = state.autoCalcEmi
    ? computedBaseEmi
    : (numOrZero(state.customEmi) > 0 ? numOrZero(state.customEmi) : computedBaseEmi);
  let activeEmi = initialEmi;
  let prin = initPrin;
  let savings = Math.max(0, numOrZero(state.initialSavings));
  const initialSavings = savings;
  const reserve = Math.max(0, numOrZero(state.savingsReserve));
  const target = Math.max(0, numOrZero(state.prepaymentTarget));
  const interval = Math.max(0, Math.round(numOrZero(state.prepaymentIntervalMonths)));
  const startMonth = Math.max(1, Math.min(tenureMonths, Math.round(numOrZero(state.savingsStartMonth)) || 1));
  const maxPrepayments = Math.max(0, Math.round(numOrZero(state.maxPrepayments)));
  const resetMap = new Map();
  (state.roiResets || []).forEach(ev => {
    const mi = Math.round(numOrZero(ev.monthIndex));
    if (mi >= 1 && ev.newRate !== "" && ev.newRate !== null && ev.newRate !== undefined) resetMap.set(Math.min(tenureMonths, mi), ev);
  });
  let activeRate = initRate;
  let accruedInterest = 0;
  // Interest accrued since the most recent EMI is tracked separately so a month-end
  // prepayment can adjust only the next EMI for interest incurred on principal that
  // the prepayment has just removed. This is deliberately local to NON_OD.
  let interestSinceLastEmi = 0;
  let pendingEmiAdjustment = 0;
  let totalInterest = 0;
  let totalSavingsDeposited = initialSavings;
  let prepaymentCount = 0;
  let totalPrepaid = 0;
  const events = [];
  const rows = [];
  let basePrin = initPrin;
  let baseAccrued = 0;
  let baseActiveEmi = initialEmi;
  let baseTotalInterest = 0;
  let basePayoffMonths = 0;

  // Continue beyond the contractual horizon to capture the actual payoff month
  // when daily accrual or a final partial payment leaves a small residual.
  for (let m = 1; m <= maxSimulationMonths && prin > 0; m++) {
    const date = new Date(Date.UTC(startYear, startMonthIndex + m - 1, 1));
    const year = date.getUTCFullYear();
    const monthIndex = date.getUTCMonth();
    const monthLength = daysInMonth(year, monthIndex);
    const emiDay = configuredDay(state.emiDay, 5, monthLength);
    const dailyDenominator = daysInYear(year);
    const openingPrin = prin;
    const openingAccruedInterest = accruedInterest;
    let monthInterest = 0, monthInterestPaid = 0, monthEmiPaid = 0, principalAmortized = 0, monthEmiAdjustment = 0;
    let resetApplied = null;
    if (resetMap.has(m)) {
      const ev = resetMap.get(m);
      activeRate = Math.max(0, numOrZero(ev.newRate));
      if (state.roiResetMode === "recalc_emi" && prin > 0) {
        activeEmi = calcDateAwareEmi(prin, activeRate, Math.max(1, tenureMonths - m + 1), year, monthIndex, requestedEmiDay, accruedInterest);
      }
      resetApplied = `ROI → ${activeRate.toFixed(2)}%${ev.note ? ` (${ev.note})` : ""}`;
    }
    for (let day = 1; day <= monthLength; day++) {
      if (prin > 0) {
        const interest = prin * (activeRate / 100) / dailyDenominator;
        accruedInterest += interest;
        interestSinceLastEmi += interest;
        monthInterest += interest;
        totalInterest += interest;
      }
      if (prin > 0 && day === emiDay) {
        const scheduledEmi = activeEmi + pendingEmiAdjustment;
        monthEmiAdjustment = pendingEmiAdjustment;
        const payment = applyEmi({ principal: prin, accruedInterest, activeEmi: scheduledEmi, roiResetMode: state.roiResetMode });
        // A timing adjustment is one-off: it clears the excess interest created
        // because the prepayment happened after the last EMI, not a permanent EMI step-up.
        if (payment.activeEmi !== scheduledEmi) activeEmi = Math.max(0, payment.activeEmi - pendingEmiAdjustment);
        pendingEmiAdjustment = 0;
        interestSinceLastEmi = 0;
        accruedInterest = payment.accruedInterest;
        monthInterestPaid += payment.interestPaid;
        monthEmiPaid += payment.emiPaid;
        principalAmortized += payment.principalPaid;
        prin = Math.max(0, prin - payment.principalPaid);
        if (prin < 1e-8) prin = 0;
        if (prin === 0) activeEmi = 0;
      }
    }

    let monthSavings = 0;
    if (prin > 0 && m >= startMonth) {
      const overrides = state.savingsOverrides || {};
      if (Object.prototype.hasOwnProperty.call(overrides, m) && overrides[m] !== "") {
        monthSavings = Math.max(0, numOrZero(overrides[m]));
      } else {
        const base = Math.max(0, numOrZero(state.monthlySavings));
        const variance = Math.max(0, numOrZero(state.savingsVariance));
        const wave = Math.sin(m * 0.65) * 0.7 + Math.cos(m * 0.27) * 0.3;
        monthSavings = Math.max(0, Math.round(base + wave * variance));
      }
      savings += monthSavings;
      totalSavingsDeposited += monthSavings;
    }

    let actionText = resetApplied || "—";
    let isTrancheRow = false;
    const intervalDue = interval > 0 && m >= startMonth && (m - startMonth + 1) % interval === 0;
    const targetReached = target > 0 && savings >= target;
    const eligibleSavings = Math.max(0, savings - reserve);
    const triggerDue = targetReached || intervalDue;
    if (prin > 0 && eligibleSavings > 0 && triggerDue && (maxPrepayments === 0 || prepaymentCount < maxPrepayments)) {
      const principalBefore = prin;
      const prepaid = Math.min(prin, eligibleSavings);
      // The new EMI is based on the reduced principal, but accrued interest since
      // the previous EMI still reflects the pre-sweep principal. Add only that
      // avoidable-interest delta to the next payment; do not capitalize it or
      // permanently increase the restructured EMI.
      const nextEmiAdjustment = state.restructureMode === "reduce_emi" && principalBefore > 0
        ? Math.max(0, interestSinceLastEmi * (prepaid / principalBefore))
        : 0;
      pendingEmiAdjustment += nextEmiAdjustment;
      prin = Math.max(0, prin - prepaid);
      savings = Math.max(reserve, savings - prepaid);
      prepaymentCount += 1;
      totalPrepaid += prepaid;
      isTrancheRow = true;
      if (prin === 0) activeEmi = 0;
      else if (state.restructureMode === "reduce_emi") {
        const nextDate = new Date(Date.UTC(year, monthIndex + 1, 1));
        activeEmi = calcDateAwareEmi(
          prin, activeRate, Math.max(1, tenureMonths - m),
          nextDate.getUTCFullYear(), nextDate.getUTCMonth(), requestedEmiDay, accruedInterest
        );
      }
      const eventLabel = `${monthLabel(m, state.startYear, state.startMonth)} #${m}`;
      actionText = `Prepayment #${prepaymentCount} ${fmtLakhs(prepaid)} applied → New Principal ${fmtINR(prin)}${prin > 0 ? `, EMI ${fmtINR(activeEmi)}` : " • Loan Cleared"}`;
      events.push({ month: m, label: eventLabel, trancheNo: prepaymentCount, sweptAmt: prepaid, newPrin: prin, newEmi: activeEmi, nextEmiAdjustment, odAfter: savings, principalBefore });
    } else if (prin > 0 && eligibleSavings >= prin && (maxPrepayments === 0 || prepaymentCount < maxPrepayments)) {
      // The savings reserve is protected; any eligible excess can close the loan.
      const principalBefore = prin;
      const prepaid = prin;
      prin = 0;
      savings -= prepaid;
      prepaymentCount += 1;
      totalPrepaid += prepaid;
      isTrancheRow = true;
      activeEmi = 0;
      actionText = `Final payoff #${prepaymentCount} ${fmtLakhs(prepaid)} applied → Loan Cleared; reserve retained`;
      events.push({ month: m, label: `${monthLabel(m, state.startYear, state.startMonth)} #${m}`, trancheNo: prepaymentCount, sweptAmt: prepaid, newPrin: 0, newEmi: 0, odAfter: savings, principalBefore });
    }

    const ymText = monthLabel(m, state.startYear, state.startMonth);
    rows.push({
      monthIndex: m, label: ymText === `Month #${m}` ? ymText : `${ymText} #${m}`,
      ymLabel: ymText, rate: activeRate, openingPrin, emiPaid: monthEmiPaid,
      openingAccruedInterest, interest: monthInterest, interestPaid: monthInterestPaid,
      closingAccruedInterest: accruedInterest, prinAmortized: principalAmortized,
      deposit: monthSavings, odBalance: savings, actionText, closingPrin: prin,
      baseClosingPrin: basePrin, isTrancheRow, isResetRow: Boolean(resetApplied),
      depositDay: null, emiDay, daysInMonth: monthLength,
      emiAdjustment: monthEmiAdjustment
    });
  }

  for (let m = 1; m <= maxSimulationMonths && basePrin > 0; m++) {
    const date = new Date(Date.UTC(startYear, startMonthIndex + m - 1, 1));
    const year = date.getUTCFullYear();
    const monthLength = daysInMonth(year, date.getUTCMonth());
    const emiDay = configuredDay(state.emiDay, 5, monthLength);
    const denom = daysInYear(year);
    for (let day = 1; day <= monthLength && basePrin > 0; day++) {
      const interest = basePrin * (initRate / 100) / denom;
      baseAccrued += interest;
      baseTotalInterest += interest;
      if (day === emiDay) {
        const baselinePayment = applyEmi({
          principal: basePrin,
          accruedInterest: baseAccrued,
          activeEmi: baseActiveEmi,
          roiResetMode: state.roiResetMode
        });
        baseActiveEmi = baselinePayment.activeEmi;
        baseAccrued = baselinePayment.accruedInterest;
        basePrin = Math.max(0, basePrin - baselinePayment.principalPaid);
      }
    }
    if (rows[m - 1]) rows[m - 1].baseClosingPrin = basePrin;
    if (basePrin <= 0) basePayoffMonths = m;
  }
  const payoffRow = rows.find(row => row.closingPrin <= 0);
  const payoffMonths = payoffRow ? payoffRow.monthIndex : 0;
  const payoffElapsedMonths = payoffRow
    ? elapsedMonthsFromPaymentPeriods(startYear, enteredMonth, payoffMonths)
    : 0;
  const basePayoffElapsedMonths = basePayoffMonths > 0
    ? elapsedMonthsFromPaymentPeriods(startYear, enteredMonth, basePayoffMonths)
    : 0;
  return {
    rows, totalTenureMonths: tenureMonths, initPrin, computedBaseEmi, initialEmi,
    finalEmi: activeEmi, trancheCount: prepaymentCount, trancheEvents: events,
    totalTrancheSwept: totalPrepaid, totalOdDeposited: totalSavingsDeposited,
    finalOdBalance: savings, finalPrin: prin, totalInterest, baseTotalInterest,
    interestSaved: Math.max(0, baseTotalInterest - totalInterest), payoffMonths,
    basePayoffMonths, payoffMonthYear: payoffRow ? payoffRow.ymLabel : `${maxSimulationMonths}m+`,
    payoffElapsedMonths, basePayoffElapsedMonths,
    monthsSaved: payoffRow && basePayoffMonths > 0 ? Math.max(0, basePayoffElapsedMonths - payoffElapsedMonths) : 0
  };
}

export function simulate(state) {
  if (state.facilityType === "NON_OD") return simulateNonOd(state);
  const tenureYrs = Math.max(0, numOrZero(state.tenureYears));
  const totalTenureMonths = Math.round(tenureYrs * 12);
  const initPrin = getEffectiveInitialPrincipal(state);
  const initRate = Math.max(0, numOrZero(state.initialRate));
  const initialOd = Math.max(0, numOrZero(state.initialOdBalance));

  if (initPrin <= 0 || totalTenureMonths <= 0) {
    return {
      rows: [], totalTenureMonths: 0, initPrin, computedBaseEmi: 0, initialEmi: 0,
      finalEmi: 0, trancheCount: 0, trancheEvents: [], totalTrancheSwept: 0,
      totalOdDeposited: initialOd, finalOdBalance: initialOd, finalPrin: initPrin,
      totalInterest: 0, baseTotalInterest: 0, interestSaved: 0, payoffMonths: 0,
      payoffMonthYear: "—", monthsSaved: 0,
      payoffElapsedMonths: 0, basePayoffElapsedMonths: 0
    };
  }

  // OD and Non-OD use the same contractual EMI solver: daily Actual/Actual
  // accrual over the entered calendar and the selected EMI day. OD offsets
  // affect accrued interest, not the contractual starting EMI.
  const enteredYear = Math.round(numOrZero(state.startYear));
  const enteredMonth = Math.round(numOrZero(state.startMonth));
  const startYear = enteredYear >= 1 ? enteredYear : 2001;
  const startMonthIndex = enteredMonth >= 1 && enteredMonth <= 12 ? enteredMonth - 1 : 0;
  const depositDay = numOrZero(state.depositDay) || 1;
  const emiDay = numOrZero(state.emiDay) || 5;
  const requestedEmiDay = Math.round(emiDay) || 5;
  const maxSimulationMonths = totalTenureMonths + 120;

  const computedBaseEmi = calcDateAwareEmi(
    initPrin, initRate, totalTenureMonths, startYear, startMonthIndex, requestedEmiDay
  );
  const customEmiVal = numOrZero(state.customEmi);
  const initialEmi = state.autoCalcEmi
    ? computedBaseEmi
    : (customEmiVal > 0 ? customEmiVal : computedBaseEmi);
  let activeEmi = initialEmi;

  const resetMap = new Map();
  (state.roiResets || []).forEach(ev => {
    const monthIndex = numOrZero(ev.monthIndex);
    if (monthIndex >= 1 && ev.newRate !== "" && ev.newRate !== null && ev.newRate !== undefined) {
      resetMap.set(Math.max(1, Math.min(totalTenureMonths, Math.round(monthIndex))), ev);
    }
  });

  let prin = initPrin;
  let basePrin = initPrin;
  let basePayoffMonths = 0;
  let activeRate = initRate;
  const netDisbursementMode = state.initialOdAccountingMode === "net_disbursement" || (!state.initialOdAccountingMode && state.deductInitialOdFromPrincipal);
  // In net-disbursement mode the opening OD funds have already reduced the loan
  // disbursement, so they cannot also remain available as an interest offset or sweep pool.
  let curOd = netDisbursementMode ? 0 : initialOd;
  let accruedInterest = 0;
  let baseAccruedInterest = 0;
  let baseActiveEmi = initialEmi;
  let trancheCount = 0;
  let totalInterest = 0;
  let baseTotalInterest = 0;
  let totalTrancheSwept = 0;
  let totalOdDeposited = initialOd;
  const trancheEvents = [];
  const rows = [];
  const maxSweepLimit = Math.max(0, Math.round(numOrZero(state.maxTranches)));
  const trancheThreshold = Math.max(0, numOrZero(state.trancheSize));
  const buffer = Math.max(0, numOrZero(state.minOdBuffer));

  for (let m = 1; m <= maxSimulationMonths && prin > 0; m++) {
    const monthDate = new Date(Date.UTC(startYear, startMonthIndex + m - 1, 1));
    const year = monthDate.getUTCFullYear();
    const monthIndex = monthDate.getUTCMonth();
    const monthLength = daysInMonth(year, monthIndex);
    const actualDepositDay = configuredDay(depositDay, 1, monthLength);
    const actualEmiDay = configuredDay(emiDay, 5, monthLength);
    const dailyDenominator = daysInYear(year);

    const openingPrin = prin;
    let resetApplied = null;
    if (resetMap.has(m)) {
      const ev = resetMap.get(m);
      activeRate = Math.max(0, numOrZero(ev.newRate));
      const remainingMonths = Math.max(1, totalTenureMonths - m + 1);
      if (state.roiResetMode === "recalc_emi" && prin > 0) {
        activeEmi = calcDateAwareEmi(
          prin, activeRate, remainingMonths, year, monthIndex, requestedEmiDay, accruedInterest
        );
      }
      resetApplied = `ROI → ${activeRate.toFixed(2)}%${ev.note ? ` (${ev.note})` : ""}`;
    }

    const openingAccruedInterest = accruedInterest;
    let monthInterest = 0;
    let monthInterestPaid = 0;
    let monthEmiPaid = 0;
    let monthPrincipalAmortized = 0;
    let monthDeposit = 0;
    const dayEvents = [];

    for (let day = 1; day <= monthLength; day++) {
      if (prin > 0 && day === actualDepositDay) {
        const deposit = deterministicDeposit(m, state);
        curOd += deposit;
        monthDeposit += deposit;
        totalOdDeposited += deposit;
      }

      if (prin > 0) {
        const interestBalance = state.odOffsetMode === "offset_interest" ? Math.max(0, prin - curOd) : prin;
        const dailyInterest = interestBalance * (activeRate / 100) / dailyDenominator;
        accruedInterest += dailyInterest;
        monthInterest += dailyInterest;
        totalInterest += dailyInterest;
      }

      if (prin > 0 && day === actualEmiDay) {
        const payment = applyEmi({
          principal: prin,
          accruedInterest,
          activeEmi,
          roiResetMode: state.roiResetMode
        });
        activeEmi = payment.activeEmi;
        accruedInterest = payment.accruedInterest;
        monthInterestPaid += payment.interestPaid;
        prin = Math.max(0, prin - payment.principalPaid);
        // Remove floating-point dust when an EMI has fully repaid the principal.
        // This prevents later days in the same month from treating the loan as open.
        if (prin < 1e-8) prin = 0;
        monthEmiPaid += payment.emiPaid;
        monthPrincipalAmortized += payment.principalPaid;
      }

    }

    let actionText = resetApplied || "—";
    let isTrancheRow = false;
    const isResetRow = Boolean(resetApplied);
    const remainingMonthsAfter = Math.max(1, totalTenureMonths - m);
    const trancheActions = [];

    // Preserve the existing month-end sweep behaviour, including repeated tranches.
    while (
      prin > 0 && trancheThreshold > 0 && Math.max(0, curOd - buffer) >= trancheThreshold &&
      (maxSweepLimit === 0 || trancheCount < maxSweepLimit)
    ) {
      const sweptAmt = Math.min(trancheThreshold, prin);
      prin = Math.max(0, prin - sweptAmt);
      curOd = Math.max(0, curOd - sweptAmt);
      trancheCount += 1;
      totalTrancheSwept += sweptAmt;
      isTrancheRow = true;

      if (prin === 0) {
        activeEmi = 0;
        trancheActions.push(`Tranche #${trancheCount} ${fmtLakhs(sweptAmt)} swept → Loan Cleared`);
      } else if (state.restructureMode === "reduce_emi") {
        const nextDate = new Date(Date.UTC(year, monthIndex + 1, 1));
        activeEmi = calcDateAwareEmi(
          prin, activeRate, remainingMonthsAfter,
          nextDate.getUTCFullYear(), nextDate.getUTCMonth(), requestedEmiDay, accruedInterest
        );
        trancheActions.push(`Tranche #${trancheCount} ${fmtLakhs(sweptAmt)} swept → EMI cut to ${fmtINR(activeEmi)} (${remainingMonthsAfter}m)`);
      } else {
        trancheActions.push(`Tranche #${trancheCount} ${fmtLakhs(sweptAmt)} swept → Tenure compressed (EMI ${fmtINR(activeEmi)})`);
      }

      trancheEvents.push({
        month: m,
        label: `${monthLabel(m, state.startYear, state.startMonth)} #${m}`,
        trancheNo: trancheCount,
        sweptAmt,
        newPrin: prin,
        newEmi: activeEmi,
        odAfter: curOd
      });
    }

    if (state.autoFullPayoff && prin > 0 && Math.max(0, curOd - buffer) >= prin) {
      const payoffAmt = prin;
      curOd = Math.max(0, curOd - payoffAmt);
      prin = 0;
      activeEmi = 0;
      isTrancheRow = true;
      trancheActions.push(`Full Payoff (${fmtLakhs(payoffAmt)}) • Buffer ${fmtINR(curOd)} kept`);
    }

    if (trancheActions.length) actionText = trancheActions.join("; ");
    const ymText = monthLabel(m, state.startYear, state.startMonth);
    const rowLabel = ymText === `Month #${m}` ? ymText : `${ymText} #${m}`;
    rows.push({
      monthIndex: m,
      label: rowLabel,
      ymLabel: ymText,
      rate: activeRate,
      openingPrin,
      emiPaid: monthEmiPaid,
      openingAccruedInterest,
      interest: monthInterest,
      interestPaid: monthInterestPaid,
      closingAccruedInterest: accruedInterest,
      prinAmortized: monthPrincipalAmortized,
      deposit: monthDeposit,
      odBalance: curOd,
      actionText,
      closingPrin: prin,
      baseClosingPrin: basePrin,
      isTrancheRow,
      isResetRow,
      depositDay: actualDepositDay,
      emiDay: actualEmiDay,
      daysInMonth: monthLength
    });

    if (prin <= 0) break;
  }

  // Run the baseline independently to its own payoff, not the OD scenario's payoff.
  for (let m = 1; m <= maxSimulationMonths && basePrin > 0; m++) {
    const monthDate = new Date(Date.UTC(startYear, startMonthIndex + m - 1, 1));
    const year = monthDate.getUTCFullYear();
    const monthLength = daysInMonth(year, monthDate.getUTCMonth());
    const actualEmiDay = configuredDay(emiDay, 5, monthLength);
    const dailyDenominator = daysInYear(year);

    for (let day = 1; day <= monthLength && basePrin > 0; day++) {
      const dailyInterest = basePrin * (initRate / 100) / dailyDenominator;
      baseAccruedInterest += dailyInterest;
      baseTotalInterest += dailyInterest;
      if (day === actualEmiDay) {
        // Baseline uses the same contractual EMI as the OD scenario. When Auto EMI
        // is OFF, compare against the user's entered EMI, not the computed suggestion.
        const baselinePayment = applyEmi({
          principal: basePrin,
          accruedInterest: baseAccruedInterest,
          activeEmi: baseActiveEmi,
          roiResetMode: state.roiResetMode
        });
        baseActiveEmi = baselinePayment.activeEmi;
        baseAccruedInterest = baselinePayment.accruedInterest;
        basePrin = Math.max(0, basePrin - baselinePayment.principalPaid);
      }
    }

    // Preserve the baseline principal series used by the existing comparison chart.
    if (rows[m - 1]) rows[m - 1].baseClosingPrin = basePrin;
    if (basePrin <= 0) basePayoffMonths = m;
  }

  const payoffMonthRow = rows.find(row => row.closingPrin <= 0);
  const payoffMonths = payoffMonthRow ? payoffMonthRow.monthIndex : 0;
  const payoffMonthYear = payoffMonthRow ? payoffMonthRow.ymLabel : `${maxSimulationMonths}m+`;
  const payoffElapsedMonths = payoffMonthRow
    ? elapsedMonthsFromPaymentPeriods(startYear, enteredMonth, payoffMonths)
    : 0;
  const basePayoffElapsedMonths = basePayoffMonths > 0
    ? elapsedMonthsFromPaymentPeriods(startYear, enteredMonth, basePayoffMonths)
    : 0;
  const monthsSaved = payoffMonthRow && basePayoffMonths > 0
    ? Math.max(0, basePayoffElapsedMonths - payoffElapsedMonths)
    : 0;
  const interestSaved = Math.max(0, baseTotalInterest - totalInterest);

  return {
    rows,
    totalTenureMonths,
    initPrin,
    computedBaseEmi,
    initialEmi,
    finalEmi: activeEmi,
    trancheCount,
    trancheEvents,
    totalTrancheSwept,
    totalOdDeposited,
    finalOdBalance: curOd,
    finalPrin: prin,
    totalInterest,
    baseTotalInterest,
    interestSaved,
    payoffMonths,
    basePayoffMonths,
    payoffMonthYear,
    payoffElapsedMonths,
    basePayoffElapsedMonths,
    monthsSaved
  };
}
