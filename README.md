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
- **Blank new sessions:** all user-editable numeric/text fields start empty; ROI reset events and month overrides start empty. No sample scenario is loaded.
- **Browser persistence:** saved sessions continue to use the existing IndexedDB and `localStorage` keys, so existing browser-saved sessions remain compatible.
- **Existing data format:** session JSON and ledger CSV exports retain their existing formats.

## GitHub Pages

The included workflow builds the app and publishes `dist/` whenever code is pushed to the `main` branch. In the repository, enable **Settings → Pages → GitHub Actions**.

For a project site, Vite uses relative asset paths so it can be hosted under a repository subpath.

## Maintenance guidance

Keep calculation rules in `src/core/loan-engine.js`; keep browser interaction, rendering and persistence in `src/app.js`; keep presentation in `src/styles.css`. Add calculation tests under `tests/` when changing loan or OD behavior.
