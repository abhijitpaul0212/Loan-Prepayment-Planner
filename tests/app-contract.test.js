import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createFreshDefaultState } from "../src/state.js";

const [html, app, styles] = await Promise.all([
  readFile(new URL("../index.html", import.meta.url), "utf8"),
  readFile(new URL("../src/app.js", import.meta.url), "utf8"),
  readFile(new URL("../src/styles.css", import.meta.url), "utf8")
]);

test("fresh application state starts blank with no sample scenario", () => {
  const state = createFreshDefaultState();
  // The calculation-engine factory remains OD-compatible; the UI applies its
  // Non-OD default separately so this preference cannot alter engine scenarios.
  assert.equal(state.facilityType, "OD");
  for (const key of [
    "principal", "tenureYears", "startYear", "startMonth", "depositDay",
    "emiDay", "initialRate", "customEmi", "initialOdBalance", "baseOdDeposit",
    "odVariance", "adhocDrag", "trancheSize", "minOdBuffer", "maxTranches"
  ]) {
    assert.equal(state[key], "", "expected " + key + " to be blank");
  }
  assert.deepEqual(state.roiResets, []);
  assert.deepEqual(state.overrides, {});
});

test("application UI defaults the facility selector and reset action to Non-OD", () => {
  assert.ok(html.includes('<option value="NON_OD" selected>Non-OD Home Loan</option>'));
  assert.ok(html.indexOf('<option value="NON_OD" selected>') < html.indexOf('<option value="OD">'));
  assert.ok(app.includes('function createFreshApplicationState()'));
  assert.ok(app.includes('return { ...createFreshDefaultState(), facilityType: "NON_OD" };'));
  assert.ok(app.includes('let state = createFreshApplicationState();'));
  assert.ok(app.includes('state = createFreshApplicationState();'));
});

test("all primary controls exist in markup and are wired by the application", () => {
  const ids = [
    "principal", "tenureYears", "startYear", "startMonth", "depositDay", "emiDay",
    "initialRate", "autoCalcEmi", "customEmi", "roiResetMode",
    "initialOdBalance", "initialOdAccountingMode", "odOffsetMode",
    "baseOdDeposit", "odVariance", "adhocDrag", "trancheSize", "minOdBuffer",
    "maxTranches", "restructureMode", "autoFullPayoff", "btnAddReset",
    "btnSaveSessionHeader", "btnSaveSessionCard", "btnClearAllSessions",
    "btnSaveSessionFile", "btnRestoreSessionFile", "sessionFileInput",
    "btnExportCsv", "btnResetDefaults", "btnClearOverrides", "ledgerFilter",
    "ledgerBody", "chartSvg", "savedSessionsList"
  ];
  for (const id of ids) {
    assert.ok(html.includes('id="' + id + '"'), "missing HTML control: " + id);
    assert.ok(app.includes('getElementById("' + id + '")'), "application does not reference: " + id);
  }
});

test("production entry point references local CSS and one application module", () => {
  assert.ok(html.includes('href="./src/styles.css"'));
  assert.ok(html.includes('src="./src/app.js"'));
  assert.equal((html.match(/<script/g) || []).length, 1);
  assert.ok(app.includes('window.addEventListener("DOMContentLoaded"'));
});

test("responsive styles preserve a scrollable ledger and adapt the main layout", () => {
  assert.ok(styles.includes(".table-wrap"));
  assert.ok(styles.includes("overflow-x: auto"));
  assert.ok(styles.includes("@media"));
  assert.ok(styles.includes(".grid-main"));
});

test("CSV export retains reconciled accrued-interest ledger columns", () => {
  for (const column of [
    "Opening Accrued Interest", "Current Month Interest Accrued",
    "Interest Paid From EMI", "Closing Accrued Interest", "Principal Amortized"
  ]) {
    assert.ok(app.includes(column), "missing CSV column: " + column);
  }
});

test("legacy initial OD state is migrated when restoring saved JSON", () => {
  assert.ok(app.includes('restoredSnapshot.initialOdAccountingMode = restoredSnapshot.deductInitialOdFromPrincipal ? "net_disbursement" : "offset_only"'));
  assert.ok(app.includes("...createFreshDefaultState()"));
  assert.ok(app.includes("...restoredSnapshot"));
});

test("payoff KPI and saved-session summaries distinguish elapsed time from payment periods", () => {
  assert.ok(app.includes("formatElapsedYM(sim.payoffElapsedMonths)"));
  assert.ok(app.includes("payment periods"));
  assert.ok(app.includes("formatElapsedYM(sim.monthsSaved)"));
});

test("saved sessions retain both browser storage backends and JSON backup paths", () => {
  assert.ok(app.includes("indexedDB.open(IDB_NAME, 1)"));
  assert.ok(app.includes("localStorage.getItem(STORAGE_KEY)"));
  assert.ok(app.includes("localStorage.setItem(STORAGE_KEY"));
  assert.ok(app.includes("JSON.stringify("));
  assert.ok(app.includes("applyRestoredPayload"));
});
