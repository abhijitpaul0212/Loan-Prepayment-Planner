# Loan Prepayment Planning Simulator

A browser-based, scenario-based **loan prepayment planning simulator** for OD and Non-OD loans. Compare hypothetical repayment plans, model planned savings and OD offsets, test user-entered rate changes, and inspect or export a month-by-month projected ledger.

**Scope and limitation:** this is a planning simulator only. It does not connect to a bank, fetch live repo or lender rates, read bank transactions, initiate payments, monitor actual repayments, or track changes in a user's behaviour. Results are estimates from the inputs and conventions described here; they are not bank statements, payoff quotes, lender-certified calculations, or guarantees. Actual lender outcomes may differ because of loan-specific day-count conventions, posting dates, rests, rounding, fees, reset rules, and prepayment conditions. Users should verify actual amounts and terms with their lender before acting.

## Feature overview

### 1. Loan setup and EMI

- Enter the starting loan principal, tenure in years, start year/month, and initial annual interest rate.
- Choose the monthly deposit day and EMI payment day independently.
  - The loan starts on day 1 of the selected start month.
  - If a chosen day does not exist in a month, that event is moved to the month's last day.
  - Blank deposit-day and EMI-day fields use day 1 and day 5 respectively.
- Use an automatically calculated EMI based on principal, rate, tenure, start calendar, and EMI day, or switch off Auto-calculate EMI and enter a hypothetical/contractual monthly EMI.
- OD and Non-OD automatic EMI use the same date-aware solver based on the simulator's Actual/Actual daily accrual and selected EMI day. The solver makes the modeled no-prepayment schedule amortize over the contractual payment count under those assumptions; it is not a lender-issued EMI quote.
- The manual EMI is used for both the OD scenario and the independent no-OD comparison baseline.
- Amounts are displayed in Indian rupees, using lakh notation below ₹1 crore and crore notation from ₹1 crore.

### 2. Scheduled annual ROI changes

- Add any number of rate-reset events within the loan tenure.
- Set the month number, new annual ROI, and an optional note for each event.
- Choose how EMI behaves when a rate reset takes effect:
  - **Keep EMI Fixed Initially (Extend/Cut Tenure):** retain the active EMI, allowing the payoff timeline to change.
  - **Recalculate EMI on Remaining Tenure:** calculate a new EMI using the remaining principal, new rate, and remaining tenure.
- If accrued interest is greater than or equal to the scheduled EMI on an EMI date, the engine steps the EMI up enough to cover accrued interest and a small principal amount.
- Rate resets are user-entered assumptions; the application does not retrieve live repo-rate announcements or bank rate changes.

### 3. Opening OD balance and accounting

- Enter an OD balance available before the loan tenure starts.
- Select one of two mutually exclusive treatments:
  - **OD Offset (offset_only):** retain the full starting loan principal; the opening OD balance can reduce interest and can be used for tranche sweeps or full payoff.
  - **Net Disbursement (net_disbursement):** subtract the opening OD amount from the starting loan principal; do not count those same opening funds again as an interest offset or sweep pool.
- The app shows the effective starting principal when Net Disbursement is selected.

### 4. Monthly OD deposits and cash-flow assumptions

- Set a baseline monthly OD deposit.
- Add a monthly variance (±) to model changing monthly surplus.
- Add a recurring monthly ad-hoc expense drag.
- The engine calculates a deterministic month-by-month deposit from the baseline, a repeatable variance pattern, and the expense drag. The result cannot fall below zero.
- A month-specific deposit override replaces the calculated deposit for that month. An override of zero skips that month's planned deposit.
- Deposits are credited on the configured deposit day. If the loan has already been paid off before that day, no later deposit is made.

### 5. OD interest treatment

Choose how the OD balance affects interest:

- **OD Balance Offsets Loan Interest (MaxGain Style):** daily interest is calculated on the positive difference between outstanding principal and OD balance, never on a negative balance.
- **Separate Savings Pool:** daily loan interest is calculated on the full outstanding principal. The OD balance remains a separate pool until it is used for a tranche sweep or payoff.

### 6. Tranche sweeps and loan restructuring

- Set a tranche sweep amount, minimum OD buffer to retain, and maximum number of sweeps.
- Set the maximum sweep count to 0 for unlimited sweeps.
- At month end, a tranche is triggered when the OD balance above the retained buffer reaches the configured tranche size and principal remains outstanding.
- A sweep reduces both the loan principal and OD balance by the amount swept (up to the outstanding principal).
- Choose the post-sweep restructuring behavior:
  - **Recalculate & Reduce EMI:** recalculate EMI over the remaining months.
  - **Keep EMI Unchanged & Compress Tenure:** retain the active EMI so the loan can finish sooner.
- Optionally enable **Auto-close loan with remaining OD**. When OD funds above the retained buffer cover the remaining principal, the engine uses the required amount to clear the loan and retains the buffer.
- The ledger and summary show sweep milestones, amounts, and resulting EMI/principal effects.

### 7. Calculate workflow and results

- Editing inputs marks the current results as out of date; it does not run the full simulation on every keystroke.
- Select **Calculate** to validate the required inputs and generate the current result.
- The Calculate status indicates whether results are current or need recalculation.
- The KPI summary reports modeled payoff timing, months saved, EMI, OD balance, interest, and comparison/savings measures.
- Each facility's comparison baseline is simulated independently using the effective starting principal, initial ROI, same calendar and EMI day, and the same starting EMI policy. It excludes OD offsets/deposits, planned savings/prepayments, scheduled ROI resets, and tranche sweeps.
- The ledger can extend up to 120 months beyond the entered tenure to show a delayed payoff. If the balance remains outstanding at that limit, payoff is explicitly reported as not reached rather than treating the horizon as payoff.
- Interest savings compare total daily interest accrued in the OD scenario against total daily interest accrued in that baseline. This is accrued-interest comparison, not merely the interest portion settled by EMI.

### 8. Chart and month-by-month ledger

- View a trajectory chart for baseline loan principal, modeled closing principal, OD balance, and tranche milestones.
- Inspect the amortization ledger month by month, including:
  - Active annual ROI
  - Opening principal and opening accrued interest
  - EMI paid
  - Current month's daily interest accrued
  - Interest paid from EMI
  - Closing accrued interest carried forward
  - Principal amortized
  - OD deposit and closing OD balance
  - Tranche, payoff, and restructuring actions
  - Closing principal
- Filter the ledger to show all months, tranche/restructure months, or ROI-reset months.
- Edit a month's OD deposit directly in the ledger to create an override; clear all overrides with **Clear Month Overrides**.
- The ledger distinguishes full-month interest accrued from the amount paid through EMI and any unpaid interest carried into the next month.

### 9. Save, restore, and export

- Save a calculated scenario in browser storage with an optional user-defined label.
- Restore a saved scenario or delete an individual saved scenario.
- Clear all browser-saved scenarios.
- Saved sessions persist across page refreshes in browser storage (IndexedDB with localStorage compatibility/fallback).
- Export a calculated scenario as a timestamped JSON backup file.
- Restore a scenario from a JSON backup file.
- Export the month-by-month ledger as CSV.
- Saving or exporting results requires a current calculation, so stale results cannot be saved as if they reflected recently edited inputs.
- Existing saved-session data is migrated with blank defaults for newer fields where needed.

### 10. Fresh-session behavior

- A fresh application load starts with blank user-entered loan and OD amounts, dates, and rates.
- No sample loan scenario or sample ROI resets/month overrides are preloaded.
- Use **Reset** to clear the current inputs, rate-reset events, and month overrides and return to the blank starting state.

## Calculation conventions and planning-only interpretation

- Daily interest accrues using the simulator's Actual/Actual convention: 365 days in a normal year and 366 days in a leap year. This is a selected modeling convention, not a claim that every Indian lender uses it.
- On a deposit day, the OD deposit is credited before that day's interest is calculated.
- Daily interest is accrued before the EMI is applied on the EMI day.
- The initial loan date is day 1 of the selected start month.
- Deposit and EMI days are independently clamped to the last day of shorter months.
- The OD scenario stops adding deposits after payoff; the independent baseline continues to its own payoff for a fair comparison.
- When the loan principal is fully repaid, small floating-point residue is normalized to zero to prevent later deposits.
- Automatic EMI is solved by iterating the exact calendar and daily-accrual/payment sequence used by the Non-OD schedule. OD uses that same starting EMI solver; the OD offset changes modeled interest, not the starting contractual EMI.
- Interest is modeled on outstanding principal for Non-OD. For OD, the selected offset mode applies the OD balance to the daily interest-bearing balance. OD deposits are credited on the configured day before that day's interest accrual; EMI is applied after that day's interest accrual.
- The simulator's posting order, rate-reset effective dates, month-end prepayment timing, reserve treatment, and rounding are assumptions. Confirm the equivalent treatment in the actual loan agreement before using a projected amount as an action amount.
- All savings, deposits, rate resets, custom EMI values, and prepayments are user-entered scenario assumptions. The app does not infer or update them from observed user behaviour.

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

Run browser end-to-end tests with:

```bash
npm run test:e2e
```

The production-ready static site is written to dist/.

## Project layout

```text
.
├── index.html                 # Application markup and user-facing controls
├── src/
│   ├── styles.css             # Responsive presentation
│   ├── state.js               # Blank initial state and state factory
│   ├── app.js                 # UI rendering, events, browser storage and file workflows
│   └── core/
│       └── loan-engine.js     # EMI, daily interest, OD and amortization simulation
├── tests/
│   └── loan-engine.test.js    # Calculation and regression tests
├── e2e/
│   └── application.spec.js    # Browser workflow tests
└── .github/
    └── workflows/             # CI and GitHub Pages deployment workflows
```

## Design and maintenance notes

- **No application framework:** the application is plain JavaScript and CSS. Vite provides the development server and production build.
- **Calculation/UI separation:** src/core/loan-engine.js accepts the application state and returns simulation results without manipulating the DOM.
- **Application entry point:** index.html loads src/app.js as its application module.
- **Browser-only operation:** loan calculations run in the browser; no bank credentials or external financial account connection is required.
- **Compatibility:** legacy saved sessions using the former initial-OD checkbox are mapped to the corrected Net Disbursement treatment to avoid counting the same opening funds twice.
- Keep calculation rules in src/core/loan-engine.js, browser interaction and persistence in src/app.js, and presentation in src/styles.css. Add regression tests when changing loan, OD, or calendar behavior.

## GitHub Pages

The included workflow builds the app and publishes dist/ when code is pushed to the main branch. In the repository, enable **Settings → Pages → GitHub Actions**.

For a project site, Vite uses relative asset paths so it can be hosted under a repository subpath.
