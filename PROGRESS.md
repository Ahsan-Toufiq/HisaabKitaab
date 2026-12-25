# Hisaab Kitaab progress

## Current State & Next Exact Step
Live at https://hisaab-kitaab-85vr.onrender.com. Separate workspace and superadmin sign-in passed repeat sign-in in production Chromium. First-time activation has its own form.
When an owned hostname is selected, configure the Render static domain and DNS, add its API origin, and verify HTTPS sign-in.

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
