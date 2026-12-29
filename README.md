# The Estate Journal

A property ledger for rent, utilities, payments, and resident statements. The SPA lives in `frontend/`. The backend package in `backend/` can run locally or mount under `/api/hk` inside an existing Node service.

## Run locally

Use Node 22 or 24 and PostgreSQL 15 or newer. Create a dedicated development database and roles for the schema owner and `hk_runtime`. Copy `.env.example` to `.env` and set both connection URLs. If the migration role cannot create schemas, have a database administrator create `hisaab_kitaab` with that role as owner.

```sh
npm ci
npm run migrate
psql "$HK_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/sql/runtime-grants.sql
HK_PLATFORM_NAME='Your name' HK_PLATFORM_LOGIN='your-login' npm run bootstrap
npm run api
```

In a second terminal, run `npm run dev` and open `http://127.0.0.1:5173/admin` for the superadmin portal. Enter the platform activation code in **Activate account**, then sign in on the same page. Landlords, managers and residents use the root page. Set up the first organization with the landlord’s name and username. A blank organization name uses the landlord’s name. Usernames are unique across the platform and case-insensitive. Share the one-time code privately using **Copy invitation**. After activation, users sign in with their username and password. The API resolves organisation membership from the authenticated user.

## Billing behavior

- Landlords can set an optional monthly due day and payment instructions under **Properties → Edit property**. A due day beyond the end of a month uses its last day. Current settings appear on the online statement and every newly generated PDF for that property. The activity log retains each issued copy.

- The ledger marks a statement **Overdue** when its configured due date has passed in Pakistan and the selected month's balance is still due. Pending entries remain visible even when a recorded balance is overdue. **Statement month** lists regular billed months through the current month and months with saved statement activity. Future months stay restricted for residents.
- Periods are calendar months in Pakistan Standard Time. The ledger records PKR in integer paisa and supports leases with inclusive first and last billed months.
- Base rent changes take effect in the specified month. Fixed charges recur at a configurable interval. Variable charges require an amount or an explicit zero for each scheduled period.
- A shared rule distributes one total among its selected units or current leases. Custom weights must total 100%. Equal and weighted shares use largest-remainder rounding, so they sum to the original bill. A vacant unit or ended tenant's share stays with the property.
- Bills are calculated on demand from a consistent database snapshot. A revised amount or late expense can change prior statements and opening balances. Statements can be exported with outstanding entries. These PDFs are marked provisional and show the totals from recorded entries. Generate a fresh PDF after entering charges to get the updated statement. Each export saves the exact PDF and an activity event in one transaction. Landlords can retrieve the issued copy from **Activity log** even after edits. Monthly notes and their text colour belong to one lease and one period.
- A negative balance denotes arrears and a positive balance denotes credit. Payments and signed adjustments are recorded separately. Positive adjustments reduce dues, and both the actor and reason appear in the audit log. Use a signed adjustment to correct a posted movement.
- Managers can view workspace ledgers. The landlord controls their permissions to enter expenses, record payments, and export statements. Residents see only their assigned lease. Authentication uses time-limited bearer sessions held in browser memory. A reload requires sign-in.

## Property and statement records

Open **Properties**, select a unit and use **Edit lease** to inspect or correct the saved information. The optional phone and CNIC belong to the lease. Only the landlord can retrieve these fields. Initial rent corrections recalculate the lease history. Use **Schedule rent** in the ledger for an increase effective later.

Under `/api/hk`, `PATCH /properties/:id` updates the name and address, and `PATCH /units/:id` updates the label. `GET /units/:id/leases` returns paginated lease history and rent terms. `PUT /leases/:id/details` saves the complete lease form. `PUT /leases/:id/note` accepts a billing month, plain-text body and six-digit hex colour. An empty body clears the note. `POST /leases/:id/invoice?month=YYYY-MM` issues a new PDF. `GET /documents/:id` retrieves the bytes referenced by its audit event.

Migration 003 adds the global username index. Before upgrading another installation, check for duplicate lowercased logins and resolve them with the account holders. Reapply runtime grants after migration. Issued PDFs grow the shared PostgreSQL database with usage, so include them in backup and capacity planning.

## Shared supplier expenses

From **Billing desk → Shared expenses**, enter a property's supplier total, choose recipients and review the posted shares. Add a component for a different allocation method or rate. Within each usage component enter cumulative readings in the same units. The engine subtracts each immediate sub-meter from its parent and distributes the remaining consumption. Vacant-unit shares are charged to the property. Amounts use integer paisa, readings use thousandths, and percentages use basis points.

Money paid directly to a supplier credits the paying tenant in the payment month. Money collected by a landlord goes through the existing tenant payment form. Record a subsequent transfer of those collected funds to the supplier as a landlord payment. Corrections and reversals retain their audit records. Open an existing bill and choose **Reuse split** to copy it into a later period with fresh closing readings, payments and occupants. End any old variable rule for the same expense before the first period using the new split.

All routes below use the existing authenticated `/api/hk` namespace. Staff with billing permission can post, revise and cancel bills. Staff with payments permission can record and reverse supplier payments. Residents receive their own posted shares and credits through their statements.

| Request | Behaviour |
| --- | --- |
| GET /shared-bills | Paginated register, filter by month, property UUID or search text |
| GET /shared-bills/setups | Latest reusable split per series awaiting entry in the requested month |
| GET /shared-bills/:id | Current calculation, allocated shares and payment history |
| POST /shared-bills/preview | Validate title, propertyId, month, total and parts. Returns shares and confirmation digest |
| POST /shared-bills | Post the previewed payload with confirmation. Optional reuseFrom copies a series to a later month |
| PUT /shared-bills/:id | Recalculate with confirmation and current version |
| POST /shared-bills/:id/payments | Record payer, paidOn, amount, optional note and tenant leaseId |
| POST /supplier-payments/:id/reverse | Reverse a payment with a reason |
| POST /shared-bills/:id/cancel | Remove unpaid shares with a reason and current version |

Posting, revision, cancellation and payment writes require a UUID Idempotency-Key. Reapply the scoped runtime grants after migrations.

## Monthly utility and tenancy operations

Use **Billing desk → Charge rules → New charge rule → Shared utility or metered bill** to configure participants and meter connections before the first supplier bill. **Monthly entries → Enter readings** collects the total and readings, with the last consecutive closing readings carried forward. **Edit split** sets an effective month for future changes. Existing one-time bills can be converted explicitly. Refund entries and credit rules reduce tenant dues. Choose **Rate calculation only** for privately settled meters. Their units contribute to the rate. Only distributed costs can be recorded as supplier reimbursements. For one supplier bill covering several months, use the last readings and confirm its first covered month. Overlapping bills in that series must be corrected before another is posted.

Use **Properties → unit → Move tenant out** to record departure, last rent month and who covers new utility charges from the departure month. An incoming-tenant share is held against the unit until the next lease opens. Its service month is retained and its charge appears on the incoming lease at or after its first billed month. Already-posted debts remain with their original lease. Actual stay dates and billed months are recorded separately.

The security deposit register tracks agreed, received, returned and held amounts separately from rent. CNIC files belong to a lease and are available only to landlords through authenticated requests. Uploads are capped at 5 MiB. Images are decoded and re-encoded; PDF copies (up to four pages) are rasterized with a bounded Poppler process. Linux deployments require `poppler-utils` and `util-linux` in the runtime image. Include the isolated schema in database backups. Each newly issued tenant PDF contains the CNIC and phone stored on the lease. Issued PDF archives retain the original bytes and filename.

Ledger filters combine month, property, unit, name, payment status and overdue balances. Outstanding totals use the same ledger calculation as the PDF. Past unpaid months keep their historical closing balance and carry forward to the next month. A paid stamp can coexist with an overpayment credit.

## Render deployment

The `estate-journal` static service serves `estatejournal.digi7.org`. Point the subdomain CNAME to `estate-journal.onrender.com`, set `VITE_HK_API_BASE` to the HTTPS backend URL including `/api/hk`, and allow the custom origin in `HK_FRONTEND_ORIGINS`. Keep the original `hisaab-kitaab` service for existing bookmarks. Its Render routes in `render.yaml` permanently redirect paths and query strings to the custom domain before the browser loads the app.

For a co-hosted API, package `backend/` with `npm pack --workspace backend` and pin the release in the host's lockfile. Import `createHkListener` from `@hisaab-kitaab/backend/listener`. Route only `/api/hk` and its descendants to that listener, ahead of host CORS, cookie and body parsing. Close the listener with the host process. Keep the host's normal migrations and health check independent.

Use a separate credential for each HK database role. The migration owner owns only the HK schema. Grant the runtime role the permissions in `backend/sql/runtime-grants.sql`, then verify that it lacks schema DDL and access to host tables. Set only `HK_DATABASE_URL`, `HK_FRONTEND_ORIGINS`, `HK_POOL_SIZE`, and the verified `HK_TRUST_PROXY_HOPS` value on the host. Dani's adapter also expects `HK_ENABLED=true`. Keep the migration URL outside the web service. TLS settings depend on the PostgreSQL connection endpoint. [Render Postgres connection guide](https://render.com/docs/postgresql-creating-connecting)

Verify the host home page and health endpoint alongside HK health, CORS preflight, sign-in, cross-organization access, and PDF download. Watch host memory and connection counts after enabling HK. Co-hosting shares the deployed process and PostgreSQL instance.

## Verification

```sh
npm run build
npm test
HK_TEST_DATABASE_URL="$HK_DATABASE_URL" npm test
npm audit --omit=dev
```

The integration suite requires a disposable database named `hisaab_test`, all schema migrations, restricted runtime grants, and an owner-created `public.host_sentinel` table with no grant to the runtime role. The suite creates isolated test workspaces and checks that the runtime role cannot read the sentinel. Do not point it at production.

## Dashboards and annual rent summaries

The Dashboard opens after a landlord, manager or resident signs in. Choose a reporting year and billing months. Staff can also select a property, floor, unit or tenancy. **Monthly statements → Show annual detail** contains the annual-by-floor schedule, including shared charges, supplier reimbursements, signed opening and closing balances, payment methods and settlement status. Select a month in the summary view to open the underlying statement.

**Download Excel** exports the filtered dashboard as an Excel workbook with one worksheet per section. Each section also has a standalone CSV. The print control supports saving a PDF, including the full register across pages. Pending entries flag provisional totals.

The authenticated, read-only `GET /api/hk/dashboard?year=YYYY` reads one consistent ledger snapshot. Residents are scoped to their linked lease. Managers see workspace billing and occupancy, while the deposit register remains available to the landlord and linked resident. Period activity uses the billing month assigned to each entry. Closing exposure keeps credit balances and arrears separate. Historical occupancy evaluates known stays against the current unit inventory. All money is calculated in integer paisa and displayed/exported in PKR.
