import {
  createFreshDefaultState,
  MONTH_NAMES,
  STORAGE_KEY
} from "./state.js";
import {
  numOrZero,
  fmtINR,
  fmtLakhs,
  fmtCroresOrLakhs,
  formatYM,
  calcEmi,
  monthLabel,
  simulate
} from "./core/loan-engine.js";

let state = createFreshDefaultState();
let nextResetId = 1;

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


const IDB_NAME = "LoanPrepaymentPlannerDB";
const IDB_STORE = "saved_sessions";
const IDB_KEY = "sessions_list_v1";
let savedSessionsCache = [];

function openSessionsDb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open error"));
  });
}

function readSessionsFromLocalStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function writeSessionsToLocalStorage(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch (err) {
    return false;
  }
}

async function readSessionsFromIndexedDb() {
  const db = await openSessionsDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readonly");
    const store = tx.objectStore(IDB_STORE);
    const req = store.get(IDB_KEY);
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : null);
    req.onerror = () => reject(req.error || new Error("IndexedDB read error"));
  });
}

async function writeSessionsToIndexedDb(list) {
  const db = await openSessionsDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    const store = tx.objectStore(IDB_STORE);
    const req = store.put(list, IDB_KEY);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error || new Error("IndexedDB write error"));
  });
}

function loadSavedSessions() {
  return Array.isArray(savedSessionsCache) ? savedSessionsCache : [];
}

async function hydrateSavedSessions() {
  const lsList = readSessionsFromLocalStorage();
  let idbList = null;
  try {
    idbList = await readSessionsFromIndexedDb();
  } catch (err) {
    idbList = null;
  }

  // Pick whichever store has sessions (preferring IDB if present, or syncing LS -> IDB)
  if (Array.isArray(idbList) && idbList.length > 0) {
    savedSessionsCache = idbList;
    writeSessionsToLocalStorage(idbList);
  } else if (Array.isArray(lsList) && lsList.length > 0) {
    savedSessionsCache = lsList;
    try { await writeSessionsToIndexedDb(lsList); } catch (err) {}
  } else {
    savedSessionsCache = Array.isArray(idbList) ? idbList : lsList;
  }
  renderSavedSessions();
}

async function persistSavedSessions(list) {
  const clean = Array.isArray(list) ? list : [];
  savedSessionsCache = clean;
  const lsOk = writeSessionsToLocalStorage(clean);
  let idbOk = false;
  try {
    idbOk = await writeSessionsToIndexedDb(clean);
  } catch (err) {
    idbOk = false;
  }
  return lsOk || idbOk;
}

function setSessionStatus(msg, isError = false) {
  const el = document.getElementById("sessionStatusMsg");
  if (!el) return;
  el.style.color = isError ? "var(--danger)" : "var(--accent)";
  el.textContent = msg || "";
}

function buildSessionEntry(sim, customTitle = "") {
  const now = new Date();
  const formattedTime = formatTimestamp(now);
  return {
    id: `sess_${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`,
    savedAtIso: now.toISOString(),
    savedAtFormatted: formattedTime,
    title: (customTitle || "").trim() || `Saved ${formattedTime}`,
    stateSnapshot: JSON.parse(JSON.stringify(state)),
    outputSnapshot: {
      payoffMonthYear: sim.payoffMonthYear,
      payoffSummary: sim.rows.length ? `${formatYM(sim.payoffMonths)} • Saved ${formatYM(sim.monthsSaved)}` : "No loan details entered",
      interestSavedText: `${fmtCroresOrLakhs(sim.interestSaved)} saved`,
      interestPaidText: `Paid: ${fmtCroresOrLakhs(sim.totalInterest)} vs. ${fmtCroresOrLakhs(sim.baseTotalInterest)} base`,
      finalEmiText: fmtINR(sim.finalEmi),
      initialEmiText: fmtINR(sim.initialEmi),
      finalOdText: fmtINR(sim.finalOdBalance),
      finalPrinText: fmtINR(sim.finalPrin),
      trancheCount: sim.trancheCount,
      totalTrancheSweptText: fmtLakhs(sim.totalTrancheSwept)
    }
  };
}

async function saveCurrentSession(sim) {
  const labelInput = document.getElementById("sessionLabelInput");
  const customTitle = labelInput ? labelInput.value.trim() : "";
  const entry = buildSessionEntry(sim, customTitle);

  const existing = loadSavedSessions();
  const updated = [entry, ...existing];
  const ok = await persistSavedSessions(updated);
  if (ok) {
    if (labelInput) labelInput.value = "";
    renderSavedSessions();
    setSessionStatus(`Saved session "${entry.title}" (${entry.savedAtFormatted}) — persists across refreshes until deleted.`);
  } else {
    setSessionStatus("Could not save to browser storage (storage full or restricted).", true);
  }
}

function sanitizeFileSlug(name) {
  return (name || "loan_session")
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "loan_session";
}

const IDB_HANDLES_KEY = "loan_planner_downloads_dir_handle_v1";

function buildSessionFileName(dateObj = new Date()) {
  const pad2 = n => String(n).padStart(2, "0");
  const yyyy = dateObj.getFullYear();
  const mm = pad2(dateObj.getMonth() + 1);
  const dd = pad2(dateObj.getDate());
  const hours24 = dateObj.getHours();
  const ampm = hours24 >= 12 ? "pm" : "am";
  const hours12 = pad2(hours24 % 12 === 0 ? 12 : hours24 % 12);
  const min = pad2(dateObj.getMinutes());
  const sec = pad2(dateObj.getSeconds());
  return `loan_planner_saved_${yyyy}-${mm}-${dd}_${hours12}-${min}-${sec}_${ampm}.json`;
}

async function saveCachedDirHandle(dirHandle) {
  try {
    const db = await openSessionsDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(dirHandle, IDB_HANDLES_KEY);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {}
}

async function getCachedDirHandle() {
  try {
    const db = await openSessionsDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_HANDLES_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    return null;
  }
}

async function verifyHandlePermission(handle, readWrite = true) {
  if (!handle) return false;
  const opts = { mode: readWrite ? "readwrite" : "read" };
  try {
    if ((await handle.queryPermission(opts)) === "granted") return true;
    if ((await handle.requestPermission(opts)) === "granted") return true;
  } catch (err) {}
  return false;
}

async function resolveDownloadsDirectory(readWrite = true) {
  // 1. Reuse previously authorized Downloads directory handle if available
  const cached = await getCachedDirHandle();
  if (cached && (await verifyHandlePermission(cached, readWrite))) {
    return cached;
  }

  // 2. Ask user to pick the Downloads folder once via Directory Picker starting in Downloads
  if (typeof window.showDirectoryPicker === "function") {
    const pickedDir = await window.showDirectoryPicker({
      id: "loan-planner-downloads-only",
      mode: readWrite ? "readwrite" : "read",
      startIn: "downloads"
    });
    await saveCachedDirHandle(pickedDir);
    return pickedDir;
  }
  return null;
}

async function saveSessionToFilesystem(sim) {
  const labelInput = document.getElementById("sessionLabelInput");
  const customTitle = labelInput ? labelInput.value.trim() : "";
  const now = new Date();
  const entry = buildSessionEntry(sim, customTitle);
  entry.savedAtIso = now.toISOString();
  entry.savedAtFormatted = formatTimestamp(now);
  if (!customTitle) {
    entry.title = `Saved ${entry.savedAtFormatted}`;
  }

  // Also keep a copy in browser saved list so user can see/manage it here if desired
  const existing = loadSavedSessions();
  await persistSavedSessions([entry, ...existing]);
  renderSavedSessions();

  const fileName = buildSessionFileName(now);

  const payload = JSON.stringify({
    app: "Loan Prepayment Planner",
    version: 1,
    location: "Downloads",
    fileName,
    exportedAt: entry.savedAtIso,
    session: entry
  }, null, 2);

  // Path A: Desktop Chromium browsers supporting File System Access API (saves directly in Downloads)
  if (typeof window.showDirectoryPicker === "function") {
    try {
      const downloadsDir = await resolveDownloadsDirectory(true);
      if (downloadsDir) {
        const fileHandle = await downloadsDir.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(payload);
        await writable.close();
        if (labelInput) labelInput.value = "";
        setSessionStatus(`Saved "${fileName}" directly to Downloads.`);
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") {
        setSessionStatus("File save cancelled.");
        return;
      }
      // Fall through to showSaveFilePicker / mobile download fallback
    }
  }

  // Path B: Fallback File Picker starting in Downloads with exact filename
  if (typeof window.showSaveFilePicker === "function") {
    try {
      const handle = await window.showSaveFilePicker({
        id: "loan-planner-save-file-downloads",
        startIn: "downloads",
        suggestedName: fileName,
        types: [{
          description: "Loan Prepayment Session JSON",
          accept: { "application/json": [".json"] }
        }]
      });
      const writable = await handle.createWritable();
      await writable.write(payload);
      await writable.close();
      if (labelInput) labelInput.value = "";
      setSessionStatus(`Saved "${handle.name || fileName}" in Downloads.`);
      return;
    } catch (err) {
      if (err && err.name === "AbortError") {
        setSessionStatus("File save cancelled.");
        return;
      }
    }
  }

  // Path C: Mobile browsers (Android Chrome / iOS Safari) & non-FS-API browsers
  // Saves directly to device Downloads folder with exact loan_planner_saved_<timestamp>_<am/pm>.json name
  const blob = new Blob([payload], { type: "application/json;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  if (labelInput) labelInput.value = "";
  setSessionStatus(`Downloaded "${fileName}" to Downloads.`);
}

function applyRestoredPayload(rawText, fileName = "file") {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    setSessionStatus(`Invalid JSON in "${fileName}".`, true);
    return;
  }

  const sessionObj = parsed && parsed.session && parsed.session.stateSnapshot
    ? parsed.session
    : (parsed && parsed.stateSnapshot ? parsed : null);

  if (!sessionObj || !sessionObj.stateSnapshot) {
    setSessionStatus(`"${fileName}" is not a valid Loan Prepayment Planner session file.`, true);
    return;
  }

  const restoredSnapshot = JSON.parse(JSON.stringify(sessionObj.stateSnapshot));
  // Migrate legacy sessions: the former checkbox represented net principal while
  // leaving the same OD funds in the offset pool. Preserve the user's intended
  // net-disbursement selection, but apply the corrected non-duplicating treatment.
  if (!restoredSnapshot.initialOdAccountingMode) {
    restoredSnapshot.initialOdAccountingMode = restoredSnapshot.deductInitialOdFromPrincipal ? "net_disbursement" : "offset_only";
  }
  state = {
    ...createFreshDefaultState(),
    ...restoredSnapshot,
    roiResets: Array.isArray(sessionObj.stateSnapshot.roiResets)
      ? JSON.parse(JSON.stringify(sessionObj.stateSnapshot.roiResets))
      : [],
    overrides: sessionObj.stateSnapshot.overrides && typeof sessionObj.stateSnapshot.overrides === "object"
      ? JSON.parse(JSON.stringify(sessionObj.stateSnapshot.overrides))
      : {}
  };

  const maxId = state.roiResets.reduce((acc, r) => Math.max(acc, Number(r.id) || 0), 0);
  nextResetId = maxId + 1;

  syncInputsFromState();
  refreshAll(true);
  const label = sessionObj.title || fileName;
  const stamp = sessionObj.savedAtFormatted ? ` (${sessionObj.savedAtFormatted})` : "";
  setSessionStatus(`Restored session "${label}"${stamp}`);
}

function isMobileTouchDevice() {
  const coarsePointer = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const ua = navigator.userAgent || "";
  const mobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
  return Boolean(coarsePointer || mobileUa || (navigator.maxTouchPoints && navigator.maxTouchPoints > 1 && !window.matchMedia("(pointer: fine)").matches));
}

function readUploadedFileAsText(file, onLoaded) {
  if (!file) return;
  if (typeof file.text === "function") {
    file.text().then(txt => onLoaded(String(txt || ""), file.name)).catch(() => {
      const reader = new FileReader();
      reader.onload = ev => onLoaded(String((ev.target && ev.target.result) || ""), file.name);
      reader.onerror = () => setSessionStatus(`Could not read "${file.name}".`, true);
      reader.readAsText(file);
    });
    return;
  }
  const reader = new FileReader();
  reader.onload = ev => onLoaded(String((ev.target && ev.target.result) || ""), file.name);
  reader.onerror = () => setSessionStatus(`Could not read "${file.name}".`, true);
  reader.readAsText(file);
}

function triggerNativeFileChooser() {
  const fileInput = document.getElementById("sessionFileInput");
  if (!fileInput) {
    setSessionStatus("File picker is unavailable on this device.", true);
    return;
  }
  try {
    fileInput.value = "";
  } catch (err) {}
  try {
    fileInput.showPicker();
  } catch (err) {
    fileInput.click();
  }
}

async function restoreSessionFromFilesystem() {
  // On mobile devices, native file input reliably opens Android Files/Downloads & iOS Files app
  // without desktop File System Access picker quirks.
  if (isMobileTouchDevice() || typeof window.showOpenFilePicker !== "function") {
    triggerNativeFileChooser();
    return;
  }

  // Path A: Directly open from cached Downloads directory handle if granted (Desktop)
  try {
    const cachedDir = await getCachedDirHandle();
    if (cachedDir) {
      const [handle] = await window.showOpenFilePicker({
        id: "loan-planner-restore-file-downloads",
        startIn: cachedDir,
        multiple: false,
        types: [{
          description: "Loan Prepayment Session JSON",
          accept: { "application/json": [".json"] }
        }]
      });
      const file = await handle.getFile();
      const text = await file.text();
      applyRestoredPayload(text, file.name);
      return;
    }
  } catch (err) {
    if (err && err.name === "AbortError") {
      setSessionStatus("File selection cancelled.");
      return;
    }
    // If cached handle is stale/invalid, fall through to Path B
  }

  // Path B: Open File Picker routed directly to Downloads (Desktop)
  try {
    const [handle] = await window.showOpenFilePicker({
      id: "loan-planner-restore-file-downloads",
      startIn: "downloads",
      multiple: false,
      types: [{
        description: "Loan Prepayment Session JSON",
        accept: { "application/json": [".json"] }
      }]
    });
    const file = await handle.getFile();
    const text = await file.text();
    applyRestoredPayload(text, file.name);
    return;
  } catch (err) {
    if (err && err.name === "AbortError") {
      setSessionStatus("File selection cancelled.");
      return;
    }
    // Fallback to native file chooser if blocked or unsupported in embedded webviews
    triggerNativeFileChooser();
  }
}

function restoreSessionById(id) {
  const sessions = loadSavedSessions();
  const found = sessions.find(s => s.id === id);
  if (!found || !found.stateSnapshot) return;

  state = {
    ...createFreshDefaultState(),
    ...JSON.parse(JSON.stringify(found.stateSnapshot)),
    roiResets: Array.isArray(found.stateSnapshot.roiResets)
      ? JSON.parse(JSON.stringify(found.stateSnapshot.roiResets))
      : [],
    overrides: found.stateSnapshot.overrides && typeof found.stateSnapshot.overrides === "object"
      ? JSON.parse(JSON.stringify(found.stateSnapshot.overrides))
      : {}
  };

  const maxId = state.roiResets.reduce((acc, r) => Math.max(acc, Number(r.id) || 0), 0);
  nextResetId = maxId + 1;

  syncInputsFromState();
  refreshAll(true);
  setSessionStatus(`Restored "${found.title}" (${found.savedAtFormatted})`);
}

async function deleteSessionById(id) {
  const sessions = loadSavedSessions().filter(s => s.id !== id);
  await persistSavedSessions(sessions);
  renderSavedSessions();
  setSessionStatus("Deleted saved session.");
}

async function clearAllSessions() {
  await persistSavedSessions([]);
  renderSavedSessions();
  setSessionStatus("Cleared all saved sessions.");
}

function renderSavedSessions() {
  const container = document.getElementById("savedSessionsList");
  if (!container) return;
  const sessions = loadSavedSessions();

  if (!sessions.length) {
    container.innerHTML = `<div class="hint">No saved sessions yet. Click <b>Save Session</b>, <b>Save to File</b>, or <b>Restore from File</b>.</div>`;
    return;
  }

  container.innerHTML = sessions.map(s => {
    const out = s.outputSnapshot || {};
    return `
      <div class="saved-item" data-id="${s.id}">
        <div class="saved-item-header">
          <div>
            <div class="saved-item-title">${s.title}</div>
            <div class="saved-item-time">${s.savedAtFormatted}</div>
          </div>
        </div>
        <div class="saved-item-meta">
          Payoff: <b>${out.payoffMonthYear || "—"}</b> (${out.payoffSummary || ""}) •
          <b>${out.interestSavedText || ""}</b><br/>
          Final EMI: <b>${out.finalEmiText || "—"}</b> • OD Bal: <b>${out.finalOdText || "—"}</b> • Sweeps: <b>${out.trancheCount ?? 0}</b>
        </div>
        <div class="saved-item-actions">
          <button type="button" class="primary btn-restore-sess">Restore</button>
          <button type="button" class="danger-outline btn-delete-sess">Delete</button>
        </div>
      </div>
    `;
  }).join("");

  container.querySelectorAll(".btn-restore-sess").forEach(btn => {
    btn.addEventListener("click", e => {
      const id = e.target.closest(".saved-item").dataset.id;
      restoreSessionById(id);
    });
  });

  container.querySelectorAll(".btn-delete-sess").forEach(btn => {
    btn.addEventListener("click", e => {
      const id = e.target.closest(".saved-item").dataset.id;
      deleteSessionById(id);
    });
  });
}

function renderKpis(sim) {
  const kpiRow = document.getElementById("kpiRow");
  const hasLoan = sim.rows.length > 0;
  const items = [
    {
      label: "Payoff Month / Years",
      val: hasLoan ? sim.payoffMonthYear : "—",
      sub: hasLoan ? `${formatYM(sim.payoffMonths)} • Saved ${formatYM(sim.monthsSaved)}` : "Enter Principal, Tenure & ROI",
      cls: hasLoan ? "info" : ""
    },
    {
      label: "Interest Accrued & Saved",
      val: hasLoan ? `${fmtCroresOrLakhs(sim.interestSaved)} saved` : "₹0.00L saved",
      sub: `Accrued: ${fmtCroresOrLakhs(sim.totalInterest)} vs. ${fmtCroresOrLakhs(sim.baseTotalInterest)} base`,
      cls: hasLoan ? "good" : ""
    },
    {
      label: "Final EMI (Post-Restructure)",
      val: fmtINR(sim.finalEmi),
      sub: `Initial EMI: ${fmtINR(sim.initialEmi)}`,
      cls: ""
    },
    {
      label: "Final OD Balance",
      val: fmtINR(sim.finalOdBalance),
      sub: `Loan balance: ${fmtINR(sim.finalPrin)}`,
      cls: (hasLoan && sim.finalPrin === 0) ? "good" : ""
    }
  ];
  kpiRow.innerHTML = items.map(k => `
    <div class="kpi">
      <div class="label">${k.label}</div>
      <div class="val ${k.cls}">${k.val}</div>
      <div class="sub">${k.sub}</div>
    </div>
  `).join("");
}

function buildLoanGlimpseHtml(sim) {
  const rawPrin = Math.max(0, numOrZero(state.principal));
  const effPrin = sim.initPrin;
  const prinText = ((state.initialOdAccountingMode === "net_disbursement" || (!state.initialOdAccountingMode && state.deductInitialOdFromPrincipal)) && numOrZero(state.initialOdBalance) > 0 && effPrin !== rawPrin)
    ? `${fmtINR(effPrin)} net (Gross ${fmtINR(rawPrin)})`
    : fmtINR(effPrin);

  const sYear = numOrZero(state.startYear);
  const sMonth = numOrZero(state.startMonth);
  const startMY = (sYear > 0 && sMonth >= 1 && sMonth <= 12)
    ? `${MONTH_NAMES[sMonth - 1]} ${sYear}`
    : "Not set";

  const tenureYrs = numOrZero(state.tenureYears);
  const tenureText = tenureYrs > 0 ? `${tenureYrs}y (${Math.round(tenureYrs * 12)}m)` : "—";
  const roiText = `${Math.max(0, numOrZero(state.initialRate)).toFixed(2)}%`;
  const emiText = fmtINR(sim.initialEmi);

  return `
    <div class="loan-glimpse">
      <span>Loan Amt: <b>${prinText}</b></span>
      <span>Start: <b>${startMY}</b></span>
      <span>Tenure: <b>${tenureText}</b></span>
      <span>ROI: <b>${roiText}</b></span>
      <span>EMI: <b>${emiText}</b></span>
    </div>
  `;
}

function renderChart(sim) {
  const svg = document.getElementById("chartSvg");
  const box = document.getElementById("trancheSummaryBox");
  const rows = sim.rows;
  if (!rows.length) {
    svg.innerHTML = `<text x="410" y="150" text-anchor="middle" font-size="13" fill="#64748b">Enter Loan Principal, Tenure (Years), and Initial Annual ROI (%) to generate trajectory.</text>`;
    box.innerHTML = `Enter loan details on the left to calculate amortization, interest savings, and tranche sweeps.`;
    return;
  }
  const W = 820, H = 290;
  const pad = { top: 18, right: 20, bottom: 34, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxVal = Math.max(
    1,
    ...rows.map(r => Math.max(r.baseClosingPrin, r.closingPrin, r.odBalance))
  );

  const xPos = idx => pad.left + (idx / Math.max(1, rows.length - 1)) * plotW;
  const yPos = val => pad.top + plotH - (Math.max(0, val) / maxVal) * plotH;

  const makePath = getter => rows.map((r, i) => `${i === 0 ? "M" : "L"}${xPos(i).toFixed(1)},${yPos(getter(r)).toFixed(1)}`).join(" ");

  let gridLines = "";
  for (let g = 0; g <= 4; g++) {
    const val = (maxVal * g) / 4;
    const y = yPos(val);
    gridLines += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3,3" />`;
    gridLines += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#64748b">${fmtLakhs(val)}</text>`;
  }

  const trancheMarkers = rows
    .map((r, i) => r.isTrancheRow ? `<circle cx="${xPos(i).toFixed(1)}" cy="${yPos(r.closingPrin).toFixed(1)}" r="4.5" fill="#b45309" stroke="#fff" stroke-width="1.5" />` : "")
    .join("");

  const tickStep = Math.max(1, Math.floor(rows.length / 6));
  let xTicks = "";
  for (let i = 0; i < rows.length; i += tickStep) {
    xTicks += `<text x="${xPos(i).toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="10" fill="#64748b">M#${rows[i].monthIndex}</text>`;
  }

  svg.innerHTML = `
    ${gridLines}
    <path d="${makePath(r => r.baseClosingPrin)}" fill="none" stroke="#94a3b8" stroke-width="1.8" stroke-dasharray="5,4" />
    <path d="${makePath(r => r.closingPrin)}" fill="none" stroke="#1d4ed8" stroke-width="2.4" />
    <path d="${makePath(r => r.odBalance)}" fill="none" stroke="#0f766e" stroke-width="2.2" />
    ${trancheMarkers}
    ${xTicks}
  `;

  const glimpseHtml = buildLoanGlimpseHtml(sim);
  if (sim.trancheEvents.length) {
    box.innerHTML = glimpseHtml +
      `<div><strong>Tranche Sweeps (${sim.trancheCount}, Total ${fmtLakhs(sim.totalTrancheSwept)}):</strong> ` +
      sim.trancheEvents.map(ev =>
        `Tranche #${ev.trancheNo} at <b>${ev.label}</b> (${fmtLakhs(ev.sweptAmt)} swept → New Prin. ${fmtINR(ev.newPrin)}, New EMI ${fmtINR(ev.newEmi)})`
      ).join(" • ") + `</div>`;
  } else {
    box.innerHTML = glimpseHtml +
      `<div>No tranche sweeps triggered under current threshold/buffer settings. Adjust <b>Tranche Sweep Size</b>, <b>Min OD Buffer</b>, or <b>Monthly OD Deposit</b>.</div>`;
  }
}

function renderLedger(sim) {
  const filter = document.getElementById("ledgerFilter").value;
  const tbody = document.getElementById("ledgerBody");
  if (!sim.rows.length) {
    tbody.innerHTML = `<tr><td colspan="12" class="empty-ledger">No schedule rows yet. Enter Loan Principal and Tenure (Years) to populate the month-by-month ledger.</td></tr>`;
    return;
  }

  const filtered = sim.rows.filter(r => {
    if (filter === "tranches") return r.isTrancheRow;
    if (filter === "resets") return r.isResetRow;
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-ledger">No rows match the selected filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(r => {
    const cls = r.isTrancheRow ? "tranche-row" : (r.isResetRow ? "reset-row" : "");
    const hasOverride = Object.prototype.hasOwnProperty.call(state.overrides, r.monthIndex);
    return `
      <tr class="${cls}">
        <td>${r.label}</td>
        <td>${r.rate.toFixed(2)}%</td>
        <td>${fmtINR(r.openingPrin)}</td>
        <td>${fmtINR(r.openingAccruedInterest)}</td>
        <td>${fmtINR(r.emiPaid)}</td>
        <td>${fmtINR(r.interest)}</td>
        <td>${fmtINR(r.interestPaid)}</td>
        <td>${fmtINR(r.closingAccruedInterest)}</td>
        <td>${fmtINR(r.prinAmortized)}</td>
        <td>
          <div>+${fmtINR(r.deposit)} <input type="number" class="override-input" data-m="${r.monthIndex}" value="${hasOverride ? state.overrides[r.monthIndex] : ""}" placeholder="Auto" autocomplete="off" title="Override OD deposit for month #${r.monthIndex}" /></div>
          <div class="hint">Bal: ${fmtINR(r.odBalance)}</div>
        </td>
        <td>${r.actionText}</td>
        <td><strong>${fmtINR(r.closingPrin)}</strong></td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll(".override-input").forEach(inp => {
    inp.addEventListener("change", e => {
      const m = Number(e.target.dataset.m);
      const val = e.target.value.trim();
      if (val === "") {
        delete state.overrides[m];
      } else {
        state.overrides[m] = Math.max(0, Number(val) || 0);
      }
      refreshAll(false);
    });
  });
}

function renderResetEvents() {
  const list = document.getElementById("resetEventsList");
  if (!state.roiResets.length) {
    list.innerHTML = `<div class="hint">No ROI changes scheduled. Click "+ Add Reset" to model repo rate hikes or cuts in any month.</div>`;
    return;
  }
  const maxMonth = Math.max(1, Math.round(numOrZero(state.tenureYears) * 12) || 480);
  list.innerHTML = state.roiResets.map(ev => `
    <div class="reset-item" data-id="${ev.id}">
      <div class="reset-item-top">
        <span class="badge amber">ROI Reset Event #${ev.id}</span>
        <button type="button" class="btn-remove-reset danger-outline" style="padding:2px 7px; font-size:0.74rem;">Remove</button>
      </div>
      <div class="row-2">
        <div>
          <div class="hint">At Month #</div>
          <input type="number" class="ev-month" min="1" max="${maxMonth}" placeholder="Month #" value="${ev.monthIndex}" autocomplete="off" />
        </div>
        <div>
          <div class="hint">New Annual ROI (%)</div>
          <input type="number" class="ev-rate" step="0.05" min="0" max="30" placeholder="e.g. 8.25" value="${ev.newRate}" autocomplete="off" />
        </div>
      </div>
      <div style="margin-top:6px;">
        <input type="text" class="ev-note" placeholder="Optional label (e.g., Repo cut -25 bps)" value="${ev.note || ""}" autocomplete="off" />
      </div>
    </div>
  `).join("");

  list.querySelectorAll(".reset-item").forEach(card => {
    const id = Number(card.dataset.id);
    card.querySelector(".btn-remove-reset").addEventListener("click", () => {
      state.roiResets = state.roiResets.filter(x => x.id !== id);
      refreshAll(true);
    });
    card.querySelector(".ev-month").addEventListener("change", e => {
      const item = state.roiResets.find(x => x.id === id);
      if (item) item.monthIndex = e.target.value.trim() === "" ? "" : Math.max(1, Number(e.target.value) || 1);
      refreshAll(false);
    });
    card.querySelector(".ev-rate").addEventListener("change", e => {
      const item = state.roiResets.find(x => x.id === id);
      if (item) item.newRate = e.target.value.trim() === "" ? "" : (Number(e.target.value) || 0);
      refreshAll(false);
    });
    card.querySelector(".ev-note").addEventListener("input", e => {
      const item = state.roiResets.find(x => x.id === id);
      if (item) item.note = e.target.value;
    });
  });
}

function syncInputsFromState() {
  document.getElementById("principal").value = state.principal;
  document.getElementById("tenureYears").value = state.tenureYears;
  document.getElementById("startYear").value = state.startYear;
  document.getElementById("startMonth").value = state.startMonth;
  document.getElementById("depositDay").value = state.depositDay;
  document.getElementById("emiDay").value = state.emiDay;
  document.getElementById("initialRate").value = state.initialRate;
  document.getElementById("autoCalcEmi").checked = Boolean(state.autoCalcEmi);
  document.getElementById("customEmi").value = state.customEmi;
  document.getElementById("roiResetMode").value = state.roiResetMode;
  document.getElementById("initialOdBalance").value = state.initialOdBalance;
  document.getElementById("initialOdAccountingMode").value = state.initialOdAccountingMode || (state.deductInitialOdFromPrincipal ? "net_disbursement" : "offset_only");
  document.getElementById("baseOdDeposit").value = state.baseOdDeposit;
  document.getElementById("odVariance").value = state.odVariance;
  document.getElementById("adhocDrag").value = state.adhocDrag;
  document.getElementById("odOffsetMode").value = state.odOffsetMode;
  document.getElementById("trancheSize").value = state.trancheSize;
  document.getElementById("minOdBuffer").value = state.minOdBuffer;
  document.getElementById("maxTranches").value = state.maxTranches;
  document.getElementById("restructureMode").value = state.restructureMode;
  document.getElementById("autoFullPayoff").checked = Boolean(state.autoFullPayoff);
  document.getElementById("ledgerFilter").value = "all";
  const labelInput = document.getElementById("sessionLabelInput");
  if (labelInput) labelInput.value = "";
}

function resetEverythingToDefaults(statusNote = "") {
  state = createFreshDefaultState();
  nextResetId = 1;
  syncInputsFromState();
  refreshAll(true);
  setSessionStatus(statusNote);
}

function refreshAll(rerenderResets = false) {
  const sim = simulate(state);
  const rawPrin = numOrZero(state.principal);
  const rawInitOd = numOrZero(state.initialOdBalance);

  document.getElementById("lblPrincipal").textContent = rawPrin > 0 ? fmtLakhs(rawPrin) : "";
  document.getElementById("lblInitialOd").textContent = rawInitOd > 0 ? fmtLakhs(rawInitOd) : "";

  const netNote = document.getElementById("lblNetPrincipalNote");
  if (rawPrin <= 0) {
    netNote.textContent = "";
  } else if ((state.initialOdAccountingMode === "net_disbursement" || (!state.initialOdAccountingMode && state.deductInitialOdFromPrincipal)) && rawInitOd > 0) {
    netNote.textContent = `Net disbursed principal modeled: ${fmtINR(sim.initPrin)} (${fmtINR(rawPrin)} − ${fmtINR(rawInitOd)} initial OD); opening OD is not counted again as an offset or sweep pool.`;
  } else {
    netNote.textContent = `Effective starting loan principal: ${fmtINR(sim.initPrin)}`;
  }

  document.getElementById("lblComputedEmi").textContent = sim.computedBaseEmi > 0 ? `Auto EMI: ${fmtINR(sim.computedBaseEmi)}` : "";
  const emiInput = document.getElementById("customEmi");
  emiInput.disabled = state.autoCalcEmi;
  if (state.autoCalcEmi) {
    if (sim.computedBaseEmi > 0) {
      state.customEmi = Math.round(sim.computedBaseEmi);
      emiInput.value = state.customEmi;
    } else {
      state.customEmi = "";
      emiInput.value = "";
    }
  } else {
    emiInput.value = state.customEmi;
  }

  if (rerenderResets) renderResetEvents();
  renderKpis(sim);
  renderChart(sim);
  renderLedger(sim);
}

function bindEvents() {
  const numericKeys = [
    "principal",
    "tenureYears",
    "startYear",
    "startMonth",
    "depositDay",
    "emiDay",
    "initialRate",
    "customEmi",
    "initialOdBalance",
    "baseOdDeposit",
    "odVariance",
    "adhocDrag",
    "trancheSize",
    "minOdBuffer",
    "maxTranches"
  ];

  numericKeys.forEach(key => {
    const el = document.getElementById(key);
    el.addEventListener("input", e => {
      const raw = e.target.value.trim();
      state[key] = raw === "" ? "" : Number(raw);
      refreshAll(false);
    });
    el.addEventListener("change", e => {
      const raw = e.target.value.trim();
      state[key] = raw === "" ? "" : (Number.isNaN(Number(raw)) ? "" : Number(raw));
      refreshAll(false);
    });
  });

  document.getElementById("autoCalcEmi").addEventListener("change", e => {
    state.autoCalcEmi = e.target.checked;
    if (!state.autoCalcEmi && state.customEmi === "") {
      emiInputFocus();
    }
    refreshAll(false);
  });
  document.getElementById("initialOdAccountingMode").addEventListener("change", e => {
    state.initialOdAccountingMode = e.target.value;
    // Keep the legacy flag synchronized for older integrations/session readers.
    state.deductInitialOdFromPrincipal = e.target.value === "net_disbursement";
    refreshAll(false);
  });
  document.getElementById("roiResetMode").addEventListener("change", e => {
    state.roiResetMode = e.target.value;
    refreshAll(false);
  });
  document.getElementById("odOffsetMode").addEventListener("change", e => {
    state.odOffsetMode = e.target.value;
    refreshAll(false);
  });
  document.getElementById("restructureMode").addEventListener("change", e => {
    state.restructureMode = e.target.value;
    refreshAll(false);
  });
  document.getElementById("autoFullPayoff").addEventListener("change", e => {
    state.autoFullPayoff = e.target.checked;
    refreshAll(false);
  });
  document.getElementById("ledgerFilter").addEventListener("change", () => {
    renderLedger(simulate(state));
  });

  document.getElementById("btnSaveSessionHeader").addEventListener("click", () => {
    saveCurrentSession(simulate(state));
  });
  document.getElementById("btnSaveSessionCard").addEventListener("click", () => {
    saveCurrentSession(simulate(state));
  });
  document.getElementById("btnClearAllSessions").addEventListener("click", () => {
    clearAllSessions();
  });
  document.getElementById("btnSaveSessionFile").addEventListener("click", () => {
    saveSessionToFilesystem(simulate(state));
  });
  document.getElementById("btnRestoreSessionFile").addEventListener("click", () => {
    restoreSessionFromFilesystem();
  });
  const handleSessionFileChosen = e => {
    const inputEl = e.target;
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    readUploadedFileAsText(file, (content, fname) => {
      applyRestoredPayload(content, fname);
      try { inputEl.value = ""; } catch (err) {}
    });
  };
  const sessionFileInputEl = document.getElementById("sessionFileInput");
  sessionFileInputEl.addEventListener("change", handleSessionFileChosen);
  sessionFileInputEl.addEventListener("input", handleSessionFileChosen);

  document.getElementById("btnAddReset").addEventListener("click", () => {
    state.roiResets.push({
      id: nextResetId++,
      monthIndex: "",
      newRate: state.initialRate !== "" ? state.initialRate : "",
      note: ""
    });
    refreshAll(true);
  });

  document.getElementById("btnClearOverrides").addEventListener("click", () => {
    state.overrides = {};
    refreshAll(false);
  });

  document.getElementById("btnResetDefaults").addEventListener("click", () => {
    resetEverythingToDefaults("All fields, ROI resets, and overrides cleared.");
  });

  document.getElementById("btnExportCsv").addEventListener("click", () => {
    const sim = simulate(state);
    const headers = ["Month","Active ROI (%)","Opening Principal","Opening Accrued Interest","EMI Paid","Current Month Interest Accrued","Interest Paid From EMI","Closing Accrued Interest","Principal Amortized","OD Deposit","OD Balance","Action","Closing Principal"];
    const lines = [headers.join(",")];
    sim.rows.forEach(r => {
      const vals = [
        `"${r.label}"`,
        r.rate.toFixed(2),
        Math.round(r.openingPrin),
        Math.round(r.openingAccruedInterest),
        Math.round(r.emiPaid),
        Math.round(r.interest),
        Math.round(r.interestPaid),
        Math.round(r.closingAccruedInterest),
        Math.round(r.prinAmortized),
        Math.round(r.deposit),
        Math.round(r.odBalance),
        `"${r.actionText.replace(/"/g, '""')}"`,
        Math.round(r.closingPrin)
      ];
      lines.push(vals.join(","));
    });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "od_prepayment_ledger.csv";
    a.click();
    URL.revokeObjectURL(url);
  });
}

function emiInputFocus() {
  const el = document.getElementById("customEmi");
  if (el) el.focus();
}

window.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  resetEverythingToDefaults("");
  hydrateSavedSessions();
});

window.addEventListener("pageshow", event => {
  // DOMContentLoaded already initializes a normal page load. Rehydrate only
  // when the browser restores this page from the back/forward cache.
  if (event.persisted) {
    resetEverythingToDefaults("");
    hydrateSavedSessions();
  }
});
