# Hisaab Kitaab progress

## Current State & Next Exact Step
Migrations 006–008 and scoped runtime grants applied in production. Dani release 99a686c is deploying API 0.3.0.
Eight automated tests passed. Desktop/mobile entry, tenant settlement, next-period reuse and the rendered PDF verified locally.
Next: confirm the live setups endpoint, publish the static bundle and verify a complete issue/payment/reuse cycle in a temporary workspace.

## Shared expenses and rebrand
- [x] Review current workflows and present implementation plan
- [x] Schema, allocation, settlements and statement integration
- [x] Monthly desk, reusable setups and responsive previews
- [~] Regression, PostgreSQL, browser and release verification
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
