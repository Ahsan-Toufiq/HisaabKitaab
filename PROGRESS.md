# Hisaab Kitaab progress

## Current State & Next Exact Step
API 0.6.1 adds a unit-scoped former-tenant history and the workspace’s available activity years. No schema migration is required. Open Properties → Sample · Renewal Walkthrough Court to see Sara Malik’s upcoming expiry in Unit A and Hamza Ali’s expired agreement in Unit B. Under Occupancy history, select A to see Zain Ahmed followed by Inaya Khan. All 24 automated checks passed, and a browser check exercised the reminders, history and year picker.

Start in Tenant ledgers, December 2026, under Sample · Pending Entry Court. Sample · Rida has one pending entry and Sample · Daniyal has three. The two meters have independent rules and a November closing reading of 1,240. To compare seals, open December 2026 for Sample · Amina Noor (Paid) and Sample · Bilal (Partially paid), then November 2026 for Sample · Rida (Closed without pay).

## December walkthrough batch
- [x] Optional default payer on utility rule; preview managed amount and allow unpaid, changed or split payer before posting; prevent duplicate credits.
- [x] Place Add one-time bill next to New charge rule; optional provider name on schedule, monthly bill details and PDF.
- [x] Billing desk property/unit/tenant filters apply across entries, rules and posted bills; distinguish whole bill and filtered share.
- [x] Custom percentages: numeric-only entry including decimals/paste, inline validation, verify exact 100% on submission. Existing API already enforces exact total.
- [x] Initial/agreed deposit increase billed once in its effective month. Single tenant payment clears other charges first and then builds held (including partial/later payments); carry only aggregate arrears. Later ordinary dues never consume held.
- [x] Distinguish waived unpaid deposit, cash/bank return and applying held to bill as credit; dated ledger entries and no duplicate receipt/credit.
- [x] Expand current/former occupancy to tenant details, dated deposit transactions, CNIC and lease documents. Update retains dated previous copies; Replace discards the mistaken copy. Private downloads.
- [x] Agreement validity start/end; configurable advance renewal reminder and expired indication for current tenants in Properties.
- [x] Combinable Activity log filters (tenant, action, month, year, documents); combine property/unit/name when picking a resident lease in Invite user.
- [x] PDF seals: green Paid with settlement date; yellow Partially paid with last payment date; red Closed without pay only after due date with no payment; amount due before then.
- [x] Remove oldest-payment explanation from opening balance; preserve amounts and month links.
- [x] Pending ledger entries as individual links opening correct monthly form, rule and property; prefill known prior meter readings and show source month for gaps. Seed labelled single- and multiple-pending demo cases and supply tenant names/months.
- [x] Floor picker: First through Tenth, numeric-only alternate including 1–10 displays bare number; reconcile duplicate legacy spellings.

## Invoice and workflow revisions
- [x] Tabular PDF, signed totals, seals and deposit activity only
- [x] Calculation-only meters, managed supplier payments and four-flat demo correction
- [x] Deposit increases, deductions, resident register and private lease agreement
- [x] Property history, activity search, floor choices, move-out defaults and arrears trace
- [x] Combined reading periods, overlap protection and missing-month links
- [x] Live API, web bundle, host health, archived demo PDF and browser verification

## Tenant operations release
- [x] Move-in/out, floor, deposits and identity documents
- [x] Monthly metered rules, refunds and credits
- [x] Ledger filters, PDF breakdown, settlement stamps and names
- [x] PostgreSQL, browser workflows and PDF rendering
- [x] Deployment, live browser checks and fixture cleanup
- [x] Four-flat demo and December statement (Flat 3, Sample · Mira)

## Shared expenses and rebrand
- [x] Review current workflows and present implementation plan
- [x] Schema, allocation, settlements and statement integration
- [x] Monthly desk, reusable setups and responsive previews
- [x] Regression, PostgreSQL, browser and release verification
- [x] Rename deferred at user request

## Current release
- [x] Overdue ledger status and full statement month picker
- [x] Optional property due day and payment instructions on bills
- [x] Redesigned rent statement PDFs
- [x] Dedicated superadmin sign-in at /admin
- [x] Provisional PDFs and fresh exports when entries change
- [x] Username migration and property, unit and lease editing
- [x] Monthly notes, archived PDFs and carry-forward explanation
- [x] Directional page turns, opening cover and reduced motion
- [x] Scoped sample records and live workflow verification
- [x] Direct save link for browsers that suppress automatic downloads

## Foundation
- [x] Private repo, transparent navy/brass mark, dedicated PostgreSQL schema and roles

## Product
- [x] Platform, landlord, manager, and resident access
- [x] Rent, shared and one-time expenses, payments, carry-forward, audit, and regenerated PDFs
- [x] Responsive book workspace

## Release
- [x] TypeScript build, PostgreSQL integration tests, and local desktop/mobile browser workflow
- [x] Render static site, Dani Fastify mount, schema migrations, and role isolation
- [x] Live browser onboarding, billing, PDF, mobile, resident access, and Dani health
- [x] Optional organization name, generated workspace code, username invitations, and activation autofill
- [x] Clear workspace and superadmin sign-in options with separate first-time activation
- [ ] Custom hostname pending domain selection
