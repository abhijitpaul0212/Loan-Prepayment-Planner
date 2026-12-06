# Release validation checklist

This checklist is intended for a human browser pass before describing the application as production-ready. Automated engine tests and a successful Vite build do not replace these checks.

## Fresh start and core inputs
- [ ] Confirm the page title and visible disclaimer describe a planning simulator only, not a bank-accurate/live repayment tracker.
- [ ] Confirm the disclaimer states no bank connection, no live rate feed, and that lender figures may differ.
- [ ] Open the app in a fresh browser profile: all editable numeric/text inputs are blank and no sample scenario is loaded.
- [ ] Enter a loan start year/month, principal, tenure, and ROI. Confirm the schedule begins in the selected month.
- [ ] Confirm an OD deposit on the selected deposit day is applied before that day's interest accrual.
- [ ] Confirm EMI is applied on the selected EMI day and that blank day fields retain day 1 / day 5 defaults.

## Initial OD accounting
- [ ] OD Offset: opening OD remains in the OD balance and offsets interest only when the interest-offset mode is selected.
- [ ] Net Disbursement: opening OD reduces starting principal and is not also present in the OD offset/sweep pool.
- [ ] Switch between the two modes and confirm the principal note, chart, ledger, and summary update consistently.
- [ ] Load an older saved session containing the legacy checkbox field and confirm it maps to the matching mode without losing other inputs.

## EMI, rate resets, and tranches
- [ ] With identical principal/rate/tenure/start month/EMI day, OD and Non-OD automatic starting EMI values match.
- [ ] Verify the same loan with EMI day 5 and day 31; the displayed auto EMI and both ledgers use the selected date-aware calendar.
- [ ] Use an EMI below monthly interest in OD and Non-OD; confirm EMI steps up and a non-amortizing schedule reports payoff not reached rather than false completion.
- [ ] Confirm months-saved is not reported when the no-prepayment baseline does not pay off within the simulation horizon.
- [ ] Test both ROI reset modes with a rate increase and decrease.
- [ ] Use an intentionally low custom EMI and verify the step-up pays accrued interest plus a small principal amount in both modes.
- [ ] Test both post-tranche restructuring choices and multiple same-month tranche sweeps.
- [ ] Test maximum tranche count, minimum OD buffer, and automatic full payoff.

## Saved sessions and JSON backup/restore
- [ ] Save a named session, refresh, and restore it from the saved-session list.
- [ ] Delete one session and clear all sessions.
- [ ] Export a JSON backup, restore it in a clean browser profile, and compare all inputs and ROI reset/override rows.
- [ ] Test an older JSON backup and confirm legacy fields migrate safely.
- [ ] Confirm storage-unavailable errors are shown without crashing the calculator.

## Ledger, CSV, and chart
- [ ] Reconcile opening accrued interest + current month interest − interest paid = closing accrued interest for selected rows.
- [ ] Reconcile EMI paid = interest paid + principal amortized.
- [ ] Export CSV and compare headers, row count, and selected values with the visible ledger.
- [ ] Confirm chart series and tranche markers match the ledger's closing principal and OD balances.
- [ ] Check ledger filters and month deposit overrides.

## Responsive browser pass
- [ ] Desktop: wide ledger, chart, controls, saved-session panel.
- [ ] Tablet: stacked columns, no clipped controls, usable ledger horizontal scrolling.
- [ ] Mobile: readable form controls, usable buttons, scrollable ledger, no page-level horizontal overflow.
- [ ] Repeat on at least one Chromium browser and one Safari/WebKit browser if supported.

## Hosting and deployment
- [ ] In repository Settings → Pages, select GitHub Actions as the build/deployment source.
- [ ] Merge the reviewed deployment workflow to `main` only after approval.
- [ ] Confirm the Pages deployment workflow completes and the published site loads from the repository's Pages URL.
- [ ] Verify the site loads its JavaScript and CSS assets from the repository subpath (no 404s).
