# Hisaab Kitaab progress

## Current State & Next Exact Step
Live at https://hisaab-kitaab-85vr.onrender.com with API 0.2.4. Verified provisional download in mobile Chromium, updated total after entry, and byte-identical retrieval of the original.
Verified /admin activation, sign-in and sign-out, plus account-type enforcement on both live pages.
Redesigned A4 bills verified in production for provisional and updated statements. Local visual checks covered multi-page tables.
Migration 004 and optional property payment settings are live. Verified saving and clearing values in mobile Chromium, a February due date, PDF instructions and the original archive.
Migration 005 and overdue/month navigation are live. Verified partial and fully paid balances and both navigation directions in production mobile Chromium.
Next: configure a custom domain when an owned hostname is selected.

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
