import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

const COMMON = {
  principal: "13500000",
  tenureYears: "27",
  startYear: "2028",
  startMonth: "1",
  initialRate: "8.5",
  emiDay: "5"
};

const scenarios = [
  {
    id: "OD-01-offset-monthly-deposits-rate-resets",
    title: "OD 1 — Offset-only, recurring deposits and ROI changes",
    facility: "OD",
    values: {
      initialOdBalance: "1200000", initialOdAccountingMode: "offset_only",
      baseOdDeposit: "50000", depositDay: "1", odOffsetMode: "offset_interest",
      autoCalcEmi: true, restructureMode: "reduce_emi", trancheSize: "0",
      minOdBuffer: "0", maxTranches: "0", autoFullPayoff: false
    },
    resets: [{ month: 7, rate: "9.00" }, { month: 19, rate: "8.25" }, { month: 31, rate: "8.75" }],
    overrides: { 12: "200000", 24: "0", 36: "150000", 48: "75000" },
    expectedOpeningPrincipal: 13500000,
    expectedFacilityLabel: "Final OD Balance",
    requireEvent: false
  },
  {
    id: "OD-02-separate-pool-sweeps-reserve-auto-close",
    title: "OD 2 — Separate savings pool, sweep rules and automatic closure",
    facility: "OD",
    values: {
      initialOdBalance: "1200000", initialOdAccountingMode: "offset_only",
      baseOdDeposit: "75000", depositDay: "10", odVariance: "20000", adhocDrag: "10000",
      odOffsetMode: "separate_pool", trancheSize: "1500000", minOdBuffer: "500000",
      maxTranches: "3", restructureMode: "reduce_emi", autoFullPayoff: true,
      autoCalcEmi: false, customEmi: "100000"
    },
    resets: [{ month: 7, rate: "9.00" }, { month: 19, rate: "8.25" }, { month: 31, rate: "8.75" }, { month: 49, rate: "8.00" }],
    overrides: { 12: "200000", 24: "0", 36: "150000", 60: "0" },
    expectedOpeningPrincipal: 13500000,
    expectedFacilityLabel: "Final OD Balance",
    requireEvent: true
  },
  {
    id: "OD-03-net-disbursement-post-emi-deposits",
    title: "OD 3 — Net disbursement and post-EMI deposits",
    facility: "OD",
    values: {
      initialOdBalance: "1000000", initialOdAccountingMode: "net_disbursement",
      baseOdDeposit: "25000", depositDay: "10", odOffsetMode: "offset_interest",
      autoCalcEmi: true, restructureMode: "reduce_emi", trancheSize: "0",
      minOdBuffer: "0", maxTranches: "0", autoFullPayoff: false
    },
    resets: [{ month: 7, rate: "9.25" }, { month: 19, rate: "8.50" }, { month: 31, rate: "8.00" }],
    overrides: { 6: "100000", 12: "0", 24: "200000" },
    expectedOpeningPrincipal: 12500000,
    expectedFacilityLabel: "Final OD Balance",
    requireEvent: false
  },
  {
    id: "NOD-01-target-prepayment-recurring-savings",
    title: "Non-OD 1 — Target-based prepayment and recurring savings",
    facility: "NON_OD",
    values: {
      initialSavings: "500000", monthlySavings: "75000", savingsStartMonth: "1",
      savingsVariance: "15000", prepaymentTarget: "1500000",
      prepaymentIntervalMonths: "0", savingsReserve: "200000",
      maxPrepayments: "4", restructureModeNonOd: "reduce_emi", autoCalcEmi: true
    },
    resets: [{ month: 7, rate: "9.00" }, { month: 19, rate: "8.25" }, { month: 31, rate: "8.75" }],
    overrides: { 6: "150000", 12: "0", 18: "200000", 24: "50000" },
    expectedOpeningPrincipal: 13500000,
    expectedFacilityLabel: "Final Savings Balance",
    requireEvent: true
  },
  {
    id: "NOD-02-periodic-target-simultaneous-tenure",
    title: "Non-OD 2 — Periodic and target triggers with tenure reduction",
    facility: "NON_OD",
    values: {
      initialSavings: "300000", monthlySavings: "100000", savingsStartMonth: "1",
      savingsVariance: "0", prepaymentTarget: "2500000",
      prepaymentIntervalMonths: "12", savingsReserve: "500000",
      maxPrepayments: "5", restructureModeNonOd: "reduce_tenure", autoCalcEmi: true
    },
    resets: [{ month: 7, rate: "9.00" }, { month: 19, rate: "8.00" }, { month: 31, rate: "8.75" }, { month: 43, rate: "8.25" }],
    overrides: { 6: "200000", 12: "300000", 24: "0", 36: "500000" },
    expectedOpeningPrincipal: 13500000,
    expectedFacilityLabel: "Final Savings Balance",
    requireEvent: true
  },
  {
    id: "NOD-03-manual-emi-savings-start-payoff",
    title: "Non-OD 3 — Manual EMI, savings start, rate changes and payoff",
    facility: "NON_OD",
    values: {
      autoCalcEmi: false, customEmi: "100000",
      initialSavings: "800000", monthlySavings: "125000", savingsStartMonth: "4",
      savingsVariance: "25000", prepaymentTarget: "2000000",
      prepaymentIntervalMonths: "6", savingsReserve: "300000",
      maxPrepayments: "3", restructureModeNonOd: "reduce_emi"
    },
    resets: [{ month: 7, rate: "9.00" }, { month: 13, rate: "8.50" }, { month: 31, rate: "7.75" }, { month: 37, rate: "8.25" }],
    overrides: { 3: "200000", 6: "250000", 12: "0", 18: "300000", 24: "400000", 30: "0" },
    expectedOpeningPrincipal: 13500000,
    expectedFacilityLabel: "Final Savings Balance",
    requireEvent: true
  },
  {
    id: "NOD-04-simultaneous-target-and-periodic-trigger",
    title: "Non-OD edge — Target and periodic triggers coincide in one month",
    facility: "NON_OD",
    values: {
      initialSavings: "1300000", monthlySavings: "100000", savingsStartMonth: "1",
      savingsVariance: "0", prepaymentTarget: "1300000",
      prepaymentIntervalMonths: "1", savingsReserve: "500000",
      maxPrepayments: "1", restructureModeNonOd: "reduce_tenure", autoCalcEmi: true
    },
    resets: [],
    overrides: {},
    expectedOpeningPrincipal: 13500000,
    expectedFacilityLabel: "Final Savings Balance",
    requireEvent: true,
    expectedSimultaneousTrigger: true
  }
];

function parseCsv(source) {
  return source.trim().split(/\r?\n/).map(line => {
    const cells = [];
    let value = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && quoted && line[i + 1] === '"') { value += '"'; i++; }
      else if (ch === '"') quoted = !quoted;
      else if (ch === "," && !quoted) { cells.push(value); value = ""; }
      else value += ch;
    }
    cells.push(value);
    return cells;
  });
}

async function setValue(page, id, value) {
  const locator = page.locator(`#${id}`);
  if (typeof value === "boolean") {
    if (value) await locator.check(); else await locator.uncheck();
  } else if (id === "initialOdAccountingMode" || id === "odOffsetMode" ||
             id === "restructureMode" || id === "restructureModeNonOd") {
    await locator.selectOption(value);
  } else {
    await locator.fill(String(value));
  }
}

async function applyOverrides(page, overrides) {
  for (const [month, value] of Object.entries(overrides)) {
    const field = page.locator(`.override-input[data-m="${month}"]`);
    await expect(field, `override field for month ${month}`).toHaveCount(1);
    await field.fill(value);
    await field.press("Tab");
  }
}

async function addRateResets(page, resets) {
  for (const reset of resets) {
    await page.locator("#btnAddReset").click();
    const card = page.locator(".reset-item").last();
    await card.locator(".ev-month").fill(String(reset.month));
    await card.locator(".ev-month").dispatchEvent("change");
    await card.locator(".ev-rate").fill(reset.rate);
    await card.locator(".ev-rate").dispatchEvent("change");
  }
}

async function runScenario(page, scenario, testInfo) {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto("/");
  await page.locator("#facilityType").selectOption(scenario.facility);

  for (const [id, value] of Object.entries({ ...COMMON, ...scenario.values })) {
    await setValue(page, id, value);
  }
  await addRateResets(page, scenario.resets);

  await page.locator("#btnCalculate").click();
  await expect(page.locator("#ledgerBody tr")).not.toHaveCount(0);

  // Apply explicit month-level overrides through the same controls a borrower uses.
  // Recalculate only when overrides changed the inputs. With no overrides, the
  // first calculation is already current and the app correctly disables Calculate.
  if (Object.keys(scenario.overrides).length > 0) {
    await applyOverrides(page, scenario.overrides);
    await expect(page.locator("#btnCalculate")).toBeEnabled();
    await page.locator("#btnCalculate").click();
  }

  const kpis = await page.locator("#kpiRow .kpi").allInnerTexts();
  expect(kpis).toHaveLength(4);
  expect(kpis.join("\n").toUpperCase()).toContain(scenario.expectedFacilityLabel.toUpperCase());
  const summary = await page.locator("#kpiRow").innerText();
  const loanSummary = await page.locator("#trancheSummaryBox").innerText();
  const ledgerTitle = await page.locator("#ledgerTitle").innerText();
  const headers = await page.locator("#ledgerTableWrap thead th").allTextContents();
  const visibleRows = await page.locator("#ledgerBody tr").count();
  expect(visibleRows).toBeGreaterThan(0);
  expect(headers).toHaveLength(12);
  expect(ledgerTitle).toContain("Amortization");
  expect(loanSummary).toContain("Loan Amt:");
  expect(loanSummary).toContain("₹1,35,00,000");

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#btnExportCsv").click();
  const download = await downloadPromise;
  const csvText = await fs.readFile(await download.path(), "utf8");
  const csv = parseCsv(csvText);
  const csvHeaders = csv[0];
  const rows = csv.slice(1);
  expect(csvHeaders[0]).toBe("Month");
  expect(csvHeaders[12]).toBe("Closing Principal");
  expect(rows.length).toBe(visibleRows);
  expect(rows.length).toBeGreaterThan(0);

  const col = name => csvHeaders.indexOf(name);
  const openingCol = col("Opening Principal");
  const interestCol = col("Current Month Interest Accrued");
  const closingCol = col("Closing Principal");
  const rateCol = col("Active ROI (%)");
  const savingsCol = col(scenario.facility === "NON_OD" ? "Accumulated Savings" : "OD Balance");
  expect(openingCol).toBeGreaterThanOrEqual(0);
  expect(interestCol).toBeGreaterThanOrEqual(0);
  expect(closingCol).toBeGreaterThanOrEqual(0);
  expect(savingsCol).toBeGreaterThanOrEqual(0);

  const numeric = (row, index) => Number(row[index]);
  expect(numeric(rows[0], openingCol)).toBe(scenario.expectedOpeningPrincipal);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    expect(numeric(row, interestCol), `negative interest at ${row[0]}`).toBeGreaterThanOrEqual(0);
    expect(numeric(row, closingCol), `negative closing principal at ${row[0]}`).toBeGreaterThanOrEqual(0);
    expect(numeric(row, savingsCol), `negative savings/OD balance at ${row[0]}`).toBeGreaterThanOrEqual(0);
    if (i > 0) {
      expect(numeric(row, openingCol), `principal continuity at ${row[0]}`)
        .toBeCloseTo(numeric(rows[i - 1], closingCol), 0);
    }
  }

  const observedRates = new Set(rows.map(row => Number(row[rateCol]).toFixed(2)));
  for (const reset of scenario.resets) {
    expect(observedRates, `ROI reset to ${reset.rate}% must appear in schedule`)
      .toContain(Number(reset.rate).toFixed(2));
  }
  if (scenario.requireEvent) {
    expect(rows.some(row => /prepayment|tranche|sweep|auto.?clos/i.test(row[col(scenario.facility === "NON_OD" ? "Prepayment / Restructure" : "Action")])))
      .toBeTruthy();
  }
  if (scenario.expectedSimultaneousTrigger) {
    const eventCol = col("Prepayment / Restructure");
    const eventRows = rows.filter(row => /prepayment/i.test(row[eventCol]));
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0][0]).toBe("Jan 2028 #1");
  }

  // Save review-ready artifacts for every scenario and browser project.
  const reportDir = path.resolve("test-results/manual-review");
  await fs.mkdir(reportDir, { recursive: true });
  const prefix = `${scenario.id}-${testInfo.project.name}`;
  const csvPath = path.join(reportDir, `${prefix}.csv`);
  const jsonPath = path.join(reportDir, `${prefix}.json`);
  await fs.copyFile(await download.path(), csvPath);
  const report = {
    scenario: scenario.title,
    scenarioId: scenario.id,
    browserProject: testInfo.project.name,
    commonInputs: COMMON,
    facility: scenario.facility,
    facilityInputs: scenario.values,
    roiResets: scenario.resets,
    monthlyOverrides: scenario.overrides,
    summaryKpis: kpis,
    summaryText: summary,
    prepaymentOrSweepSummary: loanSummary,
    ledgerTitle,
    csvFile: path.basename(csvPath),
    csvHeaders,
    scheduleRowCount: rows.length,
    firstScheduleRow: rows[0],
    lastScheduleRow: rows[rows.length - 1],
    checks: {
      openingPrincipalMatches: numeric(rows[0], openingCol) === scenario.expectedOpeningPrincipal,
      nonNegativeInterestPrincipalAndSavings: true,
      principalRollForward: true,
      allConfiguredRoiResetsPresent: true,
      facilitySpecificSummaryPresent: true,
      simultaneousTargetAndIntervalTrigger: Boolean(scenario.expectedSimultaneousTrigger)
    }
  };
  await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));
  await testInfo.attach(`${prefix}-summary.json`, { path: jsonPath, contentType: "application/json" });
  await testInfo.attach(`${prefix}-amortization.csv`, { path: csvPath, contentType: "text/csv" });

  expect(pageErrors, "browser console/runtime errors").toEqual([]);
}

for (const scenario of scenarios) {
  test(scenario.title, async ({ page }, testInfo) => {
    await runScenario(page, scenario, testInfo);
  });
}
