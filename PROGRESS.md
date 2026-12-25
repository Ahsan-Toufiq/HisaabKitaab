# Hisaab Kitaab progress

## Current State & Next Exact Step
The revised SPA builds, and both routine sign-in flows passed in Chromium. Publish the new sign-in screen and verify both account types on Render.
The existing API already supports repeat sign-in without an activation code.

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
- [~] Clearly separate sign-in from first-time activation
- [ ] Custom hostname pending domain selection
