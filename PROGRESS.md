# Hisaab Kitaab progress

## Current State & Next Exact Step
Live at https://hisaab-kitaab-85vr.onrender.com with API 0.2.0. Desktop/mobile sign-in, property and lease edits, revised PDFs, archive retrieval and the manual save fallback passed production Chromium. Six sample leases verified.
Provisional exports passed local PostgreSQL and mobile Chromium. API 0.2.1 is deploying on Dani. Next: confirm the live provisional PDF, push the frontend, and verify updated totals and archive retrieval.

## Current release
- [~] Provisional PDFs and fresh exports when entries change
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
