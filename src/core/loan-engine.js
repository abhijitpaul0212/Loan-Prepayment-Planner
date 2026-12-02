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
  return "₹" + ((Number(val) || 0) / 100000).toFixed(2) + "L";
}

export function fmtCroresOrLakhs(val) {
  const abs = Math.abs(Number(val) || 0);
  const sign = Number(val) < 0 ? "-" : "";
  if (abs >= 10000000) {
    return sign + "₹" + (abs / 10000000).toFixed(2) + " Cr";
  }
  return sign + "₹" + (abs / 100000).toFixed(2) + "L";
}

export function formatYM(totalMonths) {
  const m = Math.max(0, Math.round(totalMonths));
  const y = Math.floor(m / 12);
  const rem = m % 12;
  return `${y}y ${rem}m (${m}m)`;
}

function formatTimestamp(dateObj = new Date()) {
  return dateObj.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true
  });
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
  if (sYear <= 0 || sMonth < 1 || sMonth > 12) {
    return `Month #${idx}`;
  }
  const totalMonthsFromZero = (sMonth - 1) + (idx - 1);
  const y = sYear + Math.floor(totalMonthsFromZero / 12);
  const m = totalMonthsFromZero % 12;
  return `${MONTH_NAMES[m]} ${y}`;
}

export function deterministicDeposit(idx, state) {
  if (Object.prototype.hasOwnProperty.call(state.overrides, idx) && state.overrides[idx] !== "") {
    return Math.max(0, Number(state.overrides[idx]) || 0);
  }
  const baseDep = numOrZero(state.baseOdDeposit);
  const variance = numOrZero(state.odVariance);
  const drag = numOrZero(state.adhocDrag);
  const wave = Math.sin(idx * 0.65) * 0.7 + Math.cos(idx * 0.27) * 0.3;
  const raw = baseDep + (wave * variance) - drag;
  return Math.max(0, Math.round(raw));
}

export function getEffectiveInitialPrincipal(state) {
  const rawPrin = Math.max(0, numOrZero(state.principal));
  const initOd = Math.max(0, numOrZero(state.initialOdBalance));
  if (rawPrin <= 0) return 0;
  if (state.deductInitialOdFromPrincipal) {
    return Math.max(0, rawPrin - initOd);
  }
  return rawPrin;
}

export function simulate(state) {
  const tenureYrs = Math.max(0, numOrZero(state.tenureYears));
  const totalTenureMonths = Math.round(tenureYrs * 12);
  const initPrin = getEffectiveInitialPrincipal(state);
  const initRate = Math.max(0, numOrZero(state.initialRate));
  const od = Math.max(0, numOrZero(state.initialOdBalance));

  if (initPrin <= 0 || totalTenureMonths <= 0) {
    return {
      rows: [],
      totalTenureMonths: 0,
      initPrin,
      computedBaseEmi: 0,
      initialEmi: 0,
      finalEmi: 0,
      trancheCount: 0,
      trancheEvents: [],
      totalTrancheSwept: 0,
      totalOdDeposited: od,
      finalOdBalance: od,
      finalPrin: initPrin,
      totalInterest: 0,
      baseTotalInterest: 0,
      interestSaved: 0,
      payoffMonths: 0,
      payoffMonthYear: "—",
      monthsSaved: 0
    };
  }

  const computedBaseEmi = calcEmi(initPrin, initRate, totalTenureMonths);
  const customEmiVal = numOrZero(state.customEmi);
  const initialEmi = state.autoCalcEmi
    ? computedBaseEmi
    : (customEmiVal > 0 ? customEmiVal : computedBaseEmi);
  let activeEmi = initialEmi;

  const resetMap = new Map();
  (state.roiResets || []).forEach(ev => {
    const mIdxRaw = numOrZero(ev.monthIndex);
    if (mIdxRaw >= 1 && ev.newRate !== "" && ev.newRate !== null && ev.newRate !== undefined) {
      const mIdx = Math.max(1, Math.min(totalTenureMonths, Math.round(mIdxRaw)));
      resetMap.set(mIdx, ev);
    }
  });

  let activeRate = initRate;
  let prin = initPrin;
  let basePrin = initPrin;
  const baseEmi = computedBaseEmi;
  let curOd = od;
  let trancheCount = 0;
  let totalInterest = 0;
  let baseTotalInterest = 0;
  let totalTrancheSwept = 0;
  let totalOdDeposited = curOd;
  const trancheEvents = [];
  const rows = [];
  const maxSweepLimit = Math.max(0, Math.round(numOrZero(state.maxTranches)));
  const trancheThreshold = Math.max(0, numOrZero(state.trancheSize));
  const buffer = Math.max(0, numOrZero(state.minOdBuffer));

  for (let m = 1; m <= totalTenureMonths; m++) {
    let baseInt = 0;
    if (basePrin > 0) {
      const rBase = initRate / 12 / 100;
      baseInt = basePrin * rBase;
      const baseAmort = Math.min(basePrin, Math.max(0, baseEmi - baseInt));
      baseTotalInterest += baseInt;
      basePrin = Math.max(0, basePrin - baseAmort);
    }

    const openingPrin = prin;
    let resetApplied = null;
    if (resetMap.has(m)) {
      const ev = resetMap.get(m);
      activeRate = Math.max(0, numOrZero(ev.newRate));
      const remMonths = Math.max(1, totalTenureMonths - m + 1);
      if (state.roiResetMode === "recalc_emi" && prin > 0) {
        activeEmi = calcEmi(prin, activeRate, remMonths);
      }
      resetApplied = `ROI → ${activeRate.toFixed(2)}%${ev.note ? " (" + ev.note + ")" : ""}`;
    }

    const deposit = prin > 0 ? deterministicDeposit(m, state) : 0;
    curOd += deposit;
    totalOdDeposited += deposit;

    let interest = 0;
    let emiPaid = 0;
    let prinAmortized = 0;

    if (prin > 0) {
      const rMonthly = activeRate / 12 / 100;
      const effectiveBalance = state.odOffsetMode === "offset_interest" ? Math.max(0, prin - curOd) : prin;
      interest = effectiveBalance * rMonthly;

      let effectiveEmi = activeEmi;
      if (effectiveEmi <= interest) {
        effectiveEmi = interest + Math.max(1, prin * 0.001);
        if (state.roiResetMode === "keep_emi_adjust_tenure") {
          activeEmi = effectiveEmi;
        }
      }

      const scheduledPrin = Math.max(0, effectiveEmi - interest);
      prinAmortized = Math.min(prin, scheduledPrin);
      emiPaid = interest + prinAmortized;
      totalInterest += interest;
      prin = Math.max(0, prin - prinAmortized);
    }

    let actionText = resetApplied || "—";
    let isTrancheRow = false;
    let isResetRow = Boolean(resetApplied);

    const remMonthsAfter = Math.max(1, totalTenureMonths - m);
    const sweepableOd = Math.max(0, curOd - buffer);
    const canSweepMoreTranches = maxSweepLimit === 0 || trancheCount < maxSweepLimit;

    if (prin > 0 && trancheThreshold > 0 && sweepableOd >= trancheThreshold && canSweepMoreTranches) {
      const sweptAmt = Math.min(trancheThreshold, prin);
      prin = Math.max(0, prin - sweptAmt);
      curOd = Math.max(0, curOd - sweptAmt);
      trancheCount += 1;
      totalTrancheSwept += sweptAmt;
      isTrancheRow = true;

      if (prin === 0) {
        activeEmi = 0;
        actionText = `Tranche #${trancheCount} ${fmtLakhs(sweptAmt)} swept → Loan Cleared`;
      } else if (state.restructureMode === "reduce_emi") {
        activeEmi = calcEmi(prin, activeRate, remMonthsAfter);
        actionText = `Tranche #${trancheCount} ${fmtLakhs(sweptAmt)} swept → EMI cut to ${fmtINR(activeEmi)} (${remMonthsAfter}m)`;
      } else {
        actionText = `Tranche #${trancheCount} ${fmtLakhs(sweptAmt)} swept → Tenure compressed (EMI ${fmtINR(activeEmi)})`;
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
    } else if (state.autoFullPayoff && prin > 0 && sweepableOd >= prin) {
      const payoffAmt = prin;
      curOd = Math.max(0, curOd - payoffAmt);
      prin = 0;
      activeEmi = 0;
      isTrancheRow = true;
      actionText = `Full Payoff (${fmtLakhs(payoffAmt)}) • Buffer ${fmtINR(curOd)} kept`;
    }

    const ymText = monthLabel(m, state.startYear, state.startMonth);
    const rowLabel = ymText === `Month #${m}` ? ymText : `${ymText} #${m}`;

    rows.push({
      monthIndex: m,
      label: rowLabel,
      ymLabel: ymText,
      rate: activeRate,
      openingPrin,
      emiPaid,
      interest,
      prinAmortized,
      deposit,
      odBalance: curOd,
      actionText,
      closingPrin: prin,
      baseClosingPrin: basePrin,
      isTrancheRow,
      isResetRow
    });

    if (prin <= 0) break;
  }

  const payoffMonthRow = rows.find(r => r.closingPrin <= 0);
  const payoffMonths = payoffMonthRow ? payoffMonthRow.monthIndex : totalTenureMonths;
  const payoffMonthYear = payoffMonthRow ? payoffMonthRow.ymLabel : `${totalTenureMonths}m+`;
  const monthsSaved = Math.max(0, totalTenureMonths - payoffMonths);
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
    payoffMonthYear,
    monthsSaved
  };
}
