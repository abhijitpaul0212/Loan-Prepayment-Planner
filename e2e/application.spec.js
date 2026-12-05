import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  // Force the browser download/upload fallback rather than native OS pickers.
  await page.addInitScript(() => {
    for (const key of ['showDirectoryPicker', 'showSaveFilePicker', 'showOpenFilePicker']) {
      Object.defineProperty(window, key, { value: undefined, configurable: true });
    }
  });
});

async function fillScenario(page) {
  await page.goto("/");
  await page.locator("#principal").fill("135000000");
  await page.locator("#tenureYears").fill("27");
  await page.locator("#startYear").fill("2028");
  await page.locator("#startMonth").fill("1");
  await page.locator("#initialRate").fill("8.5");
  await page.locator("#depositDay").fill("1");
  await page.locator("#emiDay").fill("5");
  await page.locator("#initialOdBalance").fill("1000000");
  await page.locator("#initialOdAccountingMode").selectOption("offset_only");
  await page.locator("#baseOdDeposit").fill("80000");
  await page.locator("#odOffsetMode").selectOption("offset_interest");
  await page.locator("#trancheSize").fill("1000000");
  await page.locator("#minOdBuffer").fill("100000");
  await page.locator("#maxTranches").fill("0");
  await page.locator("#btnCalculate").click();
  await expect(page.locator("#ledgerBody tr")).not.toHaveCount(0);
}

function parseCsv(text) {
  return text.trim().split(/\r?\n/).map(line => {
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

test("fresh load is blank and has no sample ledger or saved sessions", async ({ page }) => {
  await page.goto("/");
  for (const id of ["principal", "tenureYears", "startYear", "startMonth", "initialRate", "initialOdBalance", "baseOdDeposit"]) {
    await expect(page.locator("#" + id)).toHaveValue("");
  }
  await expect(page.locator("#ledgerBody")).toContainText("No schedule rows yet");
  await expect(page.locator("#savedSessionsList")).toContainText("No saved sessions yet");
  await expect(page.locator("#chartSvg path")).toHaveCount(0);
});

test("browser saved sessions persist across reload and restore the saved calculator state", async ({ page }) => {
  await fillScenario(page);
  await page.locator("#sessionLabelInput").fill("E2E saved scenario");
  await page.locator("#btnSaveSessionCard").click();
  await expect(page.locator("#savedSessionsList .saved-item")).toHaveCount(1);
  await expect(page.locator("#sessionStatusMsg")).toContainText("Saved");
  await page.reload();
  await expect(page.locator("#savedSessionsList .saved-item")).toHaveCount(1);
  await page.locator("#principal").fill("50000000");
  await page.locator(".btn-restore-sess").click();
  await expect(page.locator("#principal")).toHaveValue("135000000");
  await expect(page.locator("#depositDay")).toHaveValue("1");
  await expect(page.locator("#emiDay")).toHaveValue("5");
  await expect(page.locator("#initialOdAccountingMode")).toHaveValue("offset_only");
  await page.locator("#btnClearAllSessions").click();
  await expect(page.locator("#savedSessionsList")).toContainText("No saved sessions yet");
});

test("manual EMI waits for Calculate and reports zero months saved without OD payments", async ({ page }) => {
  await page.goto("/");
  await page.locator("#principal").fill("12000000");
  await page.locator("#tenureYears").fill("25");
  await page.locator("#startYear").fill("2028");
  await page.locator("#startMonth").fill("1");
  await page.locator("#initialRate").fill("8.4");
  await page.locator("#autoCalcEmi").uncheck();
  await page.locator("#customEmi").fill("100000");
  await page.locator("#initialOdBalance").fill("0");
  await page.locator("#baseOdDeposit").fill("0");
  await page.locator("#trancheSize").fill("0");
  await expect(page.locator("#ledgerBody")).toContainText("No schedule rows yet");
  await page.locator("#btnCalculate").click();
  await expect(page.locator("#kpiRow")).toContainText("₹1,00,000");
  await expect(page.locator("#kpiRow")).toContainText("Saved 0y 0m (0m)");
  await expect(page.locator("#kpiRow")).toContainText("₹0.00L saved");
});

test("tranche controls and auto-close remain usable together without a page crash", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await fillScenario(page);
  await page.locator("#principal").fill("120000000");
  await page.locator("#tenureYears").fill("25");
  await page.locator("#startYear").fill("2028");
  await page.locator("#startMonth").fill("1");
  await page.locator("#initialRate").fill("8.4");
  await page.locator("#initialOdBalance").fill("1200000");
  await page.locator("#baseOdDeposit").fill("75000");
  await page.locator("#odVariance").fill("20000");
  await page.locator("#adhocDrag").fill("10000");
  await page.locator("#odOffsetMode").selectOption("separate_pool");
  await page.locator("#trancheSize").fill("1500000");
  await page.locator("#minOdBuffer").fill("500000");
  await page.locator("#maxTranches").fill("3");
  await page.locator("#restructureMode").selectOption("reduce_emi");
  await page.locator("#autoFullPayoff").check();

  await expect(page.locator("#ledgerBody tr")).not.toHaveCount(0);
  await expect(page.locator("#trancheSummaryBox")).not.toBeEmpty();
  await expect(page.locator("#kpiRow")).toContainText("Final OD Balance");
  expect(pageErrors).toEqual([]);

  // Ensure the selected values survive the full render/recalculation cycle.
  await expect(page.locator("#trancheSize")).toHaveValue("1500000");
  await expect(page.locator("#minOdBuffer")).toHaveValue("500000");
  await expect(page.locator("#maxTranches")).toHaveValue("3");
  await expect(page.locator("#restructureMode")).toHaveValue("reduce_emi");
  await expect(page.locator("#autoFullPayoff")).toBeChecked();
});

test("JSON backup downloads and can be uploaded to restore the complete session", async ({ page }) => {
  await fillScenario(page);
  await page.locator("#initialOdAccountingMode").selectOption("net_disbursement");
  await page.locator("#baseOdDeposit").fill("91000");
  await page.locator("#btnCalculate").click();
  const downloadPromise = page.waitForEvent("download", { timeout: 10000 });
  await page.locator("#btnSaveSessionFile").click();
  await expect(page.locator("#sessionStatusMsg")).toContainText("Download requested:", { timeout: 3000 });
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^loan_planner_saved_.*\.json$/);
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const fs = await import("node:fs/promises");
  const payload = JSON.parse(await fs.readFile(filePath, "utf8"));
  expect(payload.session.stateSnapshot.principal).toBe(135000000);
  expect(payload.session.stateSnapshot.initialOdAccountingMode).toBe("net_disbursement");

  await page.locator("#btnResetDefaults").click();
  await page.locator("#btnRestoreSessionFile").click();
  await page.locator("#sessionFileInput").setInputFiles({
    name: "roundtrip.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(payload))
  });
  await expect(page.locator("#principal")).toHaveValue("135000000");
  await expect(page.locator("#initialOdAccountingMode")).toHaveValue("net_disbursement");
  await expect(page.locator("#baseOdDeposit")).toHaveValue("91000");
  await expect(page.locator("#ledgerBody tr")).not.toHaveCount(0);
});

test("CSV rows reconcile with the visible ledger and chart represents the same simulation", async ({ page }) => {
  await fillScenario(page);
  const ledgerRows = page.locator("#ledgerBody tr");
  const rowCount = await ledgerRows.count();
  expect(rowCount).toBeGreaterThan(1);
  const firstLedger = await ledgerRows.first().locator("td").allTextContents();
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#btnExportCsv").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("od_prepayment_ledger.csv");
  const fs = await import("node:fs/promises");
  const csv = parseCsv(await fs.readFile(await download.path(), "utf8"));
  expect(csv[0]).toEqual([
    "Month", "Active ROI (%)", "Opening Principal", "Opening Accrued Interest", "EMI Paid",
    "Current Month Interest Accrued", "Interest Paid From EMI", "Closing Accrued Interest",
    "Principal Amortized", "OD Deposit", "OD Balance", "Action", "Closing Principal"
  ]);
  expect(csv.length - 1).toBe(rowCount);
  expect(csv[1][0]).toBe(firstLedger[0]);
  expect(Number(csv[1][1])).toBeCloseTo(8.5, 2);
  const numeric = value => Number(value.replace(/[^0-9.-]/g, ""));
  expect(Number(csv[1][2])).toBeCloseTo(numeric(firstLedger[2]), 0);
  expect(Number(csv[1][3])).toBeCloseTo(numeric(firstLedger[3]), 0);
  expect(Number(csv[1][5])).toBeCloseTo(numeric(firstLedger[5]), 0);
  expect(Number(csv[1][7])).toBeCloseTo(numeric(firstLedger[7]), 0);
  expect(Number(csv[1][8])).toBeCloseTo(numeric(firstLedger[8]), 0);
  expect(Number(csv[1][12])).toBeCloseTo(numeric(firstLedger[11]), 0);
  await expect(page.locator("#chartSvg path")).toHaveCount(3);
  const chartPoints = await page.locator("#chartSvg path").evaluateAll(paths => paths.map(p => p.getAttribute("d")));
  expect(chartPoints.every(d => d && d.startsWith("M"))).toBeTruthy();
  const trancheRows = await page.locator("#ledgerBody tr.tranche-row").count();
  const trancheMarkers = await page.locator("#chartSvg circle").count();
  expect(trancheMarkers).toBe(trancheRows);
});

test("desktop, tablet and mobile layouts fit the viewport and keep the ledger horizontally scrollable", async ({ page }) => {
  await fillScenario(page);
  const viewport = page.viewportSize();
  const metrics = await page.evaluate(() => ({
    bodyWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth,
    gridColumns: getComputedStyle(document.querySelector(".grid-main")).gridTemplateColumns,
    ledgerClient: document.querySelector("#ledgerTableWrap").clientWidth,
    ledgerScroll: document.querySelector("#ledgerTableWrap").scrollWidth,
    chartWidth: document.querySelector("#chartSvg").getBoundingClientRect().width
  }));
  expect(metrics.bodyWidth).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.ledgerScroll).toBeGreaterThanOrEqual(metrics.ledgerClient);
  expect(metrics.chartWidth).toBeGreaterThan(0);
  if (viewport.width <= 980) {
    expect(metrics.gridColumns.split(" ").length).toBe(1);
  } else {
    expect(metrics.gridColumns.split(" ").length).toBe(2);
  }
});


test("Non-OD facility shows savings controls and facility-aware summary and ledger", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto("/");
  await page.locator("#facilityType").selectOption("NON_OD");
  await expect(page.locator("#odControlsCard")).toBeHidden();
  await expect(page.locator("#nonOdControlsCard")).toBeVisible();
  await page.locator("#principal").fill("12000000");
  await page.locator("#tenureYears").fill("25");
  await page.locator("#startYear").fill("2028");
  await page.locator("#startMonth").fill("1");
  await page.locator("#initialRate").fill("8.4");
  await page.locator("#initialSavings").fill("0");
  await page.locator("#monthlySavings").fill("25000");
  await page.locator("#savingsStartMonth").fill("1");
  await page.locator("#prepaymentTarget").fill("150000");
  await page.locator("#prepaymentIntervalMonths").fill("6");
  await page.locator("#savingsReserve").fill("50000");
  await page.locator("#maxPrepayments").fill("0");
  await page.locator("#btnCalculate").click();
  await expect(page.locator("#kpiRow")).toContainText("Final Savings Balance");
  await expect(page.locator("#trajectoryTitle")).toContainText("Accumulated Savings");
  await expect(page.locator("#ledgerTitle")).toContainText("Savings Ledger");
  await expect(page.locator("#trancheSummaryBox")).toContainText("Planned Principal Prepayments");
  await expect(page.locator("#ledgerBody tr")).not.toHaveCount(0);
  expect(pageErrors).toEqual([]);
  await page.locator("#facilityType").selectOption("OD");
  await expect(page.locator("#odControlsCard")).toBeVisible();
  await expect(page.locator("#nonOdControlsCard")).toBeHidden();
});
