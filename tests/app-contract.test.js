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
  for (const key of [
    "principal", "tenureYears", "startYear", "startMonth", "depositDay",
    "emiDay", "initialRate", "customEmi", "initialOdBalance", "baseOdDeposit",
    "odVariance", "adhocDrag", "trancheSize", "minOdBuffer", "maxTranches"
  ]) {
    assert.equal(state[key], "", `expected ${key} to be blank`);
  }
  assert.deepEqual(state.roiResets, []);
  assert.deepEqual(state.overrides, {});
});

test("every static DOM id referenced by the application exists in the HTML", () => {
  const referenced = new Set(
    [...app.matchAll(/getElementById\(["'`]([^"'`]+)["'`]\)/g)].map(match => match[1])
  );
  const declared = new Set(
    [...html.matchAll(/\\bid=["']([^"']+)["']/g)].map(match => match[1])
  );
  const missing = [...referenced].filter(id => !declared.has(id));
  assert.deepEqual(missing, []);
});

test("all primary calculator and feature controls remain present", () => {
  const requiredIds = [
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
  for (const id of requiredIds) {
    assert.match(html, new RegExp(`\\\\bid=["']${id}["']`), `missing UI control: ${id}`);
  }
});

test("production entry point references local CSS and the single application module", () => {
  assert.match(html, /href=["']\\.\\/src\\/styles\\.css["']/);
  assert.match(html, /src=["']\\.\\/src\\/app\\.js["']/);
  assert.equal((html.match(/<script\\b/g) || []).length, 1);
  assert.match(app, /window\\.addEventListener\\(["']DOMContentLoaded["']/);
});

test("responsive styles preserve a scrollable ledger and adapt the main layout", () => {
  assert.match(styles, /\\.table-wrap/);
  assert.match(styles, /overflow-x:\\s*auto/);
  assert.match(styles, /@media/);
  assert.match(styles, /\\.grid-main/);
});

test("CSV export retains the reconciled accrued-interest ledger columns", () => {
  for (const column of [
    "Opening Accrued Interest", "Current Month Interest Accrued",
    "Interest Paid From EMI", "Closing Accrued Interest", "Principal Amortized"
  ]) {
    assert.ok(app.includes(column), `missing CSV column: ${column}`);
  }
});

test("legacy initial OD state is migrated when restoring saved JSON", () => {
  assert.match(app, /restoredSnapshot\\.initialOdAccountingMode = restoredSnapshot\\.deductInitialOdFromPrincipal \\? "net_disbursement" : "offset_only"/);
  assert.match(app, /createFreshDefaultState\\(\\),\\s*\\.\\.\\.restoredSnapshot/);
});

test("saved sessions retain both browser storage backends and JSON backup paths", () => {
  assert.match(app, /indexedDB\\.open\\(IDB_NAME, 1\\)/);
  assert.match(app, /localStorage\\.getItem\\(STORAGE_KEY\\)/);
  assert.match(app, /localStorage\\.setItem\\(STORAGE_KEY/);
  assert.match(app, /JSON\\.stringify\\(/);
  assert.match(app, /applyRestoredPayload/);
});
