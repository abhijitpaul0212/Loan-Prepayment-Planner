# Loan Prepayment Planner

A maintainable, browser-based version of the supplied Loan Prepayment Planner. The original interface, styling, controls, ledger, chart, CSV export, saved-session management, JSON backup/restore, ROI resets, OD deposits and tranche-sweep behavior have been retained while the source is separated into maintainable files.

## Requirements

- Node.js 18 or newer
- npm

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite.

## Verify and build

```bash
npm test
npm run build
npm run preview
```

The production-ready static site is written to `dist/`.

## Project layout

```text
.
├── index.html                 # Application markup
├── src/
│   ├── styles.css             # Original responsive styles
│   ├── state.js               # Blank initial state and state factory
│   ├── app.js                 # DOM rendering, events, browser storage and file workflows
│   └── core/
│       └── loan-engine.js     # EMI, deposit and amortization simulation logic
├── tests/
│   └── loan-engine.test.js    # Core calculation smoke/regression tests
└── .github/
    └── workflows/
        └── deploy-pages.yml   # Optional GitHub Pages deployment
```

## Design notes

- **No framework or runtime dependency:** the application remains plain JavaScript and CSS. Vite is used only for the local development server and production build.
- **Calculation/UI separation:** `src/core/loan-engine.js` receives the current state as an argument and returns simulation results. It does not read or manipulate the DOM.
- **Single application entry point:** `index.html` contains markup only and loads `src/app.js` as its sole application module. The former inline application script has been retired to prevent duplicate logic and event handlers.
- **Initial OD accounting:** choose either OD Offset (full principal; opening OD reduces interest and remains available for sweeps) or Net Disbursement (opening OD reduces the starting principal and is not also counted as an interest offset or sweep pool). Legacy sessions using the former checkbox migrate to Net Disbursement semantics to avoid double-counting.
- **Interest savings convention:** savings compare total daily interest accrued in the modeled scenario with a baseline using the same calendar and EMI day, but no OD offset, deposits, ROI resets, or tranche sweeps. This is accrued interest, not only the amount settled by EMI.
- **EMI step-up:** when scheduled EMI cannot cover accrued interest, the engine raises the active EMI enough to pay accrued interest plus a small principal amount in both ROI reset modes; a later rate reset in recalculate-EMI mode can recalculate it again.
- **Daily interest accrual:** interest accrues each calendar day using actual/actual day count (365 or 366 days in the calendar year). The loan starts on day 1 of the selected start month. OD deposits default to day 1 and EMI defaults to day 5 when their fields are left blank. Dates beyond a month's length are clamped to month-end.
- **Legacy session compatibility:** saved snapshots that predate the deposit-day and EMI-day fields are merged with the new blank defaults, preserving the previous saved fields and behaviour.
- **Blank new sessions:** all user-editable numeric/text fields start empty; ROI reset events and month overrides start empty. No sample scenario is loaded.
- **Browser persistence:** saved sessions continue to use the existing IndexedDB and `localStorage` keys, so existing browser-saved sessions remain compatible.
- **Existing data format:** session JSON and ledger CSV exports retain their existing formats.

## GitHub Pages

The included workflow builds the app and publishes `dist/` whenever code is pushed to the `main` branch. In the repository, enable **Settings → Pages → GitHub Actions**.

For a project site, Vite uses relative asset paths so it can be hosted under a repository subpath.

## Maintenance guidance

Keep calculation rules in `src/core/loan-engine.js`; keep browser interaction, rendering and persistence in `src/app.js`; keep presentation in `src/styles.css`. Add calculation tests under `tests/` when changing loan or OD behavior.
