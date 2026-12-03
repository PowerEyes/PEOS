# PowerOS First Access & Company/Staff Handbook

This handbook is written for the current deployment: the new Supabase project
`https://mbpkfzmruxwsprgrkmwq.supabase.co` with **all migrations applied and no
seed data**. It explains where to click, what each application is for, and the
SQL fallbacks when the UI cannot bootstrap a first user.

> Rule of thumb: **company/owner/staff creation belongs in the ERP (port 3001)**.
> The SaaS website (3003) is customer-facing. The canonical platform console is
> ERP `/platform` (3001); port 3002 is a retiring redirector to it. Both share
> the same `public.organizations` table but do not automatically create ERP
> staff access.

---

## 1. Current deployment snapshot

| Item | Value |
|---|---|
| Supabase project URL | `https://mbpkfzmruxwsprgrkmwq.supabase.co` |
| Supabase project ref | `mbpkfzmruxwsprgrkmwq` |
| Migration state | Active top-level migrations applied; seeds **not** run |
| Default organisation id | `00000000-0000-0000-0000-000000000001` |
| Verified schema | 136 public tables, 166 public functions |
| Seed users/staff | None were seeded; live accounts were created through the UI |

### Live state at the last check

| Item | Current value |
|---|---|
| Organisations | `00000000-0000-0000-0000-000000000001` = `Power Eyes Opticals` (migration default); `2bd8778d-2681-4863-893f-580c7b2fa146` = `Vision Plus Opticals` (created in ERP) |
| ERP owner | `Nishanth` — `owner`, approved, in `Vision Plus Opticals`, branch `Vision Plus Main` |
| ERP staff | `nishanth8a` — `branch_manager`, approved, same org/branch; invitation accepted |
| Platform operators | `powereyes.chennai@gmail.com` is bootstrapped as `super_admin` (`platform_users.id=6ff339a7-9096-403c-9b55-b4235675ed7b`, `user_id=6333ec2c-4b87-4aab-a0db-5414b6dcc93e`, active). The canonical console is `http://localhost:3001/platform`; port 3002 now redirects there. |
| SaaS website customers | None created through port 3003 yet |

The first company/owner and the first ERP staff member have already been
created. You do **not** need to repeat Section 3 or Section 4 unless you want
another company or another staff member.

### Local services

| Service | URL | Purpose | Status |
|---|---|---|---|
| Storefront / customer portal | `http://localhost:3000` | Public optical store, Vision ID, orders | Running |
| ERP | `http://localhost:3001/login` | Company, branches, staff, POS, inventory, accounts | Running |
| SaaS platform (retiring) | `http://localhost:3002` | Redirects every legacy route to the ERP platform console | Running |
| Platform console (canonical) | `http://localhost:3001/platform` | Tenants, plans, subscriptions, dunning, platform staff | Running |
| SaaS website | `http://localhost:3003` | Marketing, plans, signup/onboarding, customer portal and support tickets | Running |
| Email service | `http://localhost:4000` | Verification and platform invitation email | Running |
| OCR service | `http://localhost:8000` | Prescription OCR | **Not running** (models/uvicorn not provisioned) |

Browser tabs were opened for ports 3000, 3001, 3002 and 3003.

---

## 2. Which app do I use?

| Task | App | Route |
|---|---|---|
| Create the first company and owner | ERP | `http://localhost:3001/onboarding` |
| Edit company profile, GST, documents, policies | ERP | `/company` |
| Add more branches | ERP | `/branches/new` |
| Invite/approve ERP staff | ERP | `/staff` |
| Tune staff role permissions | ERP | `/staff` → Permissions |
| Finish first-run setup checklist | ERP | `/setup` |
| Register a tenant as a platform operator | ERP platform console | `http://localhost:3001/platform/companies` |
| Manage platform administrators/support | ERP platform console | `http://localhost:3001/platform/admin` |
| Handle failed payments / dunning | ERP platform console | `http://localhost:3001/platform/dunning` |
| Customer signs up for SaaS | SaaS website | `http://localhost:3003/auth/signup` |
| Customer portal: plan, invoices, usage, setup checklist | SaaS website | `http://localhost:3003/dashboard` |
| Create/reply to support tickets | SaaS website | `http://localhost:3003/support` |
| Change password, enable 2FA, manage recovery codes | SaaS website | `http://localhost:3003/account/security` |
| Complete required 2FA after sign-in | SaaS website | `http://localhost:3003/auth/mfa` |
| Switch active organisation (multi-org accounts) | SaaS website | `/dashboard` → **Organisation** selector |
| Help centre / searchable FAQ | SaaS website | `http://localhost:3003/help`, `/faq` |
| Check live database/auth/email status | SaaS website | `http://localhost:3003/status` |
| Book a guided demo | SaaS website | `http://localhost:3003/demo` |
| SEO assets: sitemap, robots, OG image, favicon, JSON-LD | SaaS website | `/sitemap.xml`, `/robots.txt`, `/opengraph-image`, `/icon` |
| Run one trial expiry + dunning sweep locally | Repository script | `pnpm lifecycle:sweep` (reads `apps/saas-website/.env.local`) |
| Run trial expiry + dunning sweep over HTTP | SaaS website cron | `POST http://localhost:3003/api/cron/lifecycle` with `Authorization: Bearer $CRON_SECRET` |
| Schedule the sweep in CI | GitHub Actions | `.github/workflows/lifecycle-sweep.yml` (hourly + manual) |
| Customer creates a Vision ID (shopper account) | Storefront | `http://localhost:3000/login` |

Recovery codes use Supabase Auth's native single-use codes. The UI is wired,
but recovery codes are currently disabled in the target Supabase Auth project;
enable them in Supabase Auth settings before customers can generate them. TOTP
sign-in enforcement is already active for accounts with a verified factor.

**Do not** use the storefront at `http://localhost:3000` to create a company
or staff. Its `/login → Create account` flow creates a *customer* (`Vision ID`),
not an ERP user. Its older `/api/signup` route references legacy
`tenants`/`staff_profiles` tables and is not the company-creation path for this
install.

---

## 3. Create another company/owner in ERP

Already completed once for `Vision Plus Opticals` (owner `Nishanth`). Use these
steps only if you intentionally want a *second* company. Because an approved
member now exists, the first-run path will refuse with
**“Organisation creation is by invitation only”** unless you are a platform
operator; create additional tenants from the platform console instead.

This is the canonical no-seed bootstrap. `create_organisation()` creates:

- one row in `public.organizations`,
- one row in `public.branches`,
- one approved `owner` row in `public.profiles` for the signed-in user,
- a `trialing` row in `public.org_subscriptions` (so writes are not blocked).

### Steps

1. Open `http://localhost:3001/login`.
2. Click **“New staff? Request access”**.
3. Enter **Full name**, **Email**, and a password (8+ characters), then click
   **“Request access”**.
4. Confirm the email if Supabase Auth confirmation is enabled:
   - Supabase Studio → **Authentication → Users** → find the user → confirm, or
   - disable **Confirm email** in Auth settings for local development.
   - `create_organisation()` refuses unconfirmed users with
     `Confirm your email first`.
5. The app will show **“Waiting for approval”**. Click the small link
   **“Setting up a new organisation?”**, or go directly to
   `http://localhost:3001/onboarding`.
6. Fill in:
   - **Organisation name** (2+ characters),
   - **First branch name** (2+ characters),
   - **Branch code** (e.g. `MAIN`, max 8 characters).
7. Click **“Create organisation”**. You are redirected to `/setup` as the
   approved owner.

### Why this works

The active RPC is `public.create_organisation(p_name, p_branch_name, p_branch_code)`.
It allows the first-run bootstrap only while there is **no approved member with
an `org_id`** (or when the caller is an allow-listed platform operator). Once a
real owner exists, further companies are invitation-only.

If you see **“Organisation creation is by invitation only”**, an approved owner
already exists. Use Section 4 to add staff, or Section 7 to create another
company as a platform operator.

### SQL fallback: attach the first owner to the default organisation

Use this only if the onboarding form is unavailable. It deliberately uses the
default org row that migrations created; no seed data is involved.

```sql
-- 0. Run in Supabase SQL Editor. Replace the email.
--    If email confirmation is still pending:
update auth.users
set email_confirmed_at = coalesce(email_confirmed_at, now())
where lower(email) = lower('owner@example.com');

-- 1. Ensure the default org has a usable branch.
insert into public.branches (org_id, name, code, is_active)
values ('00000000-0000-0000-0000-000000000001', 'Main', 'MAIN', true)
on conflict do nothing;

-- 2. Make the user the approved owner.
with u as (
  select id,
         coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''),
                  split_part(email, '@', 1)) as full_name
  from auth.users
  where lower(email) = lower('owner@example.com')
)
insert into public.profiles
  (id, org_id, full_name, role_key, is_approved, deactivated)
select id,
       '00000000-0000-0000-0000-000000000001',
       full_name,
       'owner',
       true,
       false
from u
on conflict (id) do update
  set org_id = excluded.org_id,
      role_key = 'owner',
      is_approved = true,
      deactivated = false;

-- 3. Verify.
select p.full_name, p.role_key, p.is_approved, o.name as organisation
from public.profiles p
left join public.organizations o on o.id = p.org_id;
```

Refresh `http://localhost:3001` after running this.

---

## 4. Add ERP staff

Already completed once: `nishanth8a` was invited as `branch_manager`, accepted,
and is approved in `Vision Plus Opticals` / `Vision Plus Main`. Use the steps
below only to add more team members.

### UI path A — invite by email (preferred)

1. Sign in as **owner** or **admin** at `http://localhost:3001`.
2. Go to **Staff** (`/staff`).
3. Click **“Invite staff”**.
4. In the drawer:
   - **Email address** — the exact address they will sign in with,
   - **Role to assign on approval** — default `staff`,
   - branch selector — where they work (all non-admin roles are branch-bound).
5. Click **“Send instructions”**.

What happens internally:

- `public.invite_staff()` writes a `staff_invitations` row.
- The ERP calls Supabase Auth `inviteUserByEmail()` using the service-role key.
- The invitee opens the email, confirms their email, and signs in at
  `http://localhost:3001/login` **with that exact email**.
- On first app load, `(app)/layout.tsx` calls `public.claim_invitation()`. The
  pending invite becomes an approved `profiles` row with the invited role and
  branch — no manual approval click is needed.

If the email cannot be sent, the invitation row is still saved. The message
tells you to ask them to sign up with that address; once they confirm email and
sign in, the same claim step applies.

### UI path B — self signup then approve

1. Share `http://localhost:3001/login`.
2. The team member clicks **“New staff? Request access”**, fills the form, and
   submits. They see **“Waiting for approval”**.
3. As owner/admin, open **Staff** (`/staff`). They appear under
   **“Pending approval”**.
4. Click **“Staff”** or **“Admin”** to approve, or **“Reject”** to deactivate.
5. For approved staff, use the role and branch dropdowns in the row to change
   access, **Transfer** to move branch, or **Deactivate** to revoke access.

Rules enforced by the database:

- only owners can invite/approve admins; admins can approve staff only;
- nobody can change or deactivate their own role through this screen;
- an organisation must keep at least one active owner;
- `owner` cannot be granted via the Invite Staff drawer (the RPC rejects it) —
  use onboarding or the SQL fallback for owners.

### SQL fallback — approve a pending self-signup

```sql
-- List pending users and active branches.
select u.email, p.id as profile_id, p.full_name, p.role_key
from public.profiles p
join auth.users u on u.id = p.id
where p.is_approved = false
order by p.created_at desc;

select id, name, code from public.branches where is_active order by name;
```

```sql
-- Replace both placeholders.
update public.profiles
set org_id      = '00000000-0000-0000-0000-000000000001', -- or your org id
    role_key    = 'staff',        -- staff | admin | branch_manager | ...
    branch_id   = 'BRANCH_UUID',  -- required for non-admin roles
    is_approved = true,
    deactivated = false
where id = 'PROFILE_UUID';
```

### Role summary

| Role | Meaning |
|---|---|
| `owner` | Full access, including settings, staff roles, discount overrides |
| `admin` | Company-manager tier; can manage staff/inventory/finance and approve staff |
| `branch_manager` | Branch-scoped operations and manager-level settings |
| `staff`, `optometrist`, `receptionist`, `sales_executive`, `cashier`, `inventory_manager`, `lab_technician`, `accountant` | Role-appropriate permissions; tune under Staff → Permissions |

There is no literal `manager` role. Settings write authority is resolved per key
by `setting_definitions.write_role`/`write_permission`, so some keys are
owner-only regardless of the staff panel.

---

## 5. Company setup after the first login

Once signed in as owner:

| Page | What to do |
|---|---|
| `/setup` | Guided setup checklist; links to business, tax, catalogue, staff, website and sales settings |
| `/company` | Company profile hub: legal, GST, documents, branding, contact, address, hours, preferences, policies |
| `/branches/new` | Add another store location (name, code, address, phone, GSTIN) |
| `/staff` | Invite/approve staff and set permissions |
| `/settings` | Module toggles, integrations, domains, security, backup |

Company data is never deleted when a subscription expires; only edits are
paused. Default subscription status for a new org is `trialing`.

---

## 6. Platform console (canonical at 3001/platform) — operators, not ERP staff

The platform console uses a separate authorization scope:
`public.platform_users`. Being an ERP `owner` does **not** grant access here.
The ERP console at `http://localhost:3001/platform` is the single source of
truth. The old standalone app at port 3002 now redirects every route there:

- `http://localhost:3002/` → `http://localhost:3001/platform`
- `http://localhost:3002/login` → `http://localhost:3001/login?next=/platform`
- `http://localhost:3002/organisations[/:id]` → `/platform/companies[/:id]`
- `http://localhost:3002/billing`, `/support`, `/admin/invitations` → the matching `/platform/*` route

**At the last check `public.platform_users` had one active `super_admin`:**
`powereyes.chennai@gmail.com`, linked to the confirmed ERP owner Auth user
`6333ec2c-4b87-4aab-a0db-5414b6dcc93e`. Sign in at
`http://localhost:3001/login` with that account to open
`http://localhost:3001/platform`. The authenticated `/platform/dunning`,
`/platform/admin` and `/platform/security` screens have not yet been exercised
with a real browser session; unauthenticated requests correctly redirect to
`/login`.

### Bootstrap another platform administrator (no seeds)

There is no self-service platform signup. Create a confirmed Auth user first
(Supabase Studio → Authentication → Users → Add user, with **Auto Confirm**),
then link it in SQL Editor:

```sql
-- Replace the email.
insert into public.platform_users
  (user_id, email, role, platform_role, full_name, is_active)
select id,
       email,
       'super_admin',
       'super_admin',
       coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''),
                split_part(email, '@', 1)),
       true
from auth.users
where lower(email) = lower('admin@example.com')
on conflict (email) do update
  set user_id = excluded.user_id,
      role = 'super_admin',
      platform_role = 'super_admin',
      full_name = excluded.full_name,
      is_active = true;
```

Then sign in at `http://localhost:3001/login` and open
`http://localhost:3001/platform`.

### Platform actions

| Route | Action |
|---|---|
| `/platform/companies` | List tenants; **+ Register company** |
| `/platform/companies/[id]` | Company detail, subscription, usage, activity, break-glass records |
| `/platform/plans`, `/platform/subscriptions` | Manage catalogue and subscription lifecycle |
| `/platform/dunning` | Failed payments, grace windows, reminders, suspend/reactivate, credit notes |
| `/platform/billing` | Invoices, payments, refunds, revenue |
| `/platform/admin` | Platform users, roles, MFA requirement, IP allowlist, session timeout, audit log |
| `/platform/support`, `/platform/leads` | Support and sales pipeline |
| `/platform/security`, `/platform/maintenance`, `/platform/backup` | Enforcement, maintenance mode, backups |

Navigation is filtered by `platform_role`: `super_admin` sees everything;
`support`, `finance`, `billing`, `engineer` and `read_only` see only their
permitted sections. Platform operators are **not** ERP company staff; ERP staff
are created in `http://localhost:3001/staff`.

`/platform/companies` → **+ Register company** creates an `organizations` row
plus a `trialing` subscription, but despite its success message it does **not**
send an owner invitation. Create the owner via ERP `/onboarding` or the SQL
fallback in Section 3.

---

## 7. SaaS website (port 3003) — customer signup and onboarding

`http://localhost:3003` is the public marketing/product site.

- **Header links**: Product, Solutions, Pricing, Why us, Help, Demo; signed-in users also see Dashboard/Finish setup, Billing, Support and Sign out.
- `/contact` or pricing “request” form writes a lead to `public.saas_leads`;
  operators review it under platform/ERP `/platform/leads`.
- `/auth/signup` fields: **Business Name**, **Email Address**, **Password**,
  **Confirm Password**. On success it creates:
  - an Auth user,
  - an `organizations` row (`status = trial`, `plan = starter`, 14-day trial),
  - an `organization_members` row with `role = owner`,
  - an email verification record and email (email service must be running).
- Verify through `/auth/verify-email`, then complete the 7-step wizard at
  `/onboarding`:
  1. Business Profile — name, legal name, email, phone, address, city, state, pincode,
  2. Tax & Registration — GSTIN, PAN, GST applicable,
  3. Branches — name, code, phone, address,
  4. Team & Roles — informational; staff are invited from the ERP later,
  5. Catalogue — informational; import from the ERP,
  6. Business Settings — currency, financial year start,
  7. Website Setup — store name, tagline, enable online store.
- `/dashboard` shows the org, plan, subscription status, counts, trial/dunning
  banners, a setup checklist and an **Open ERP** link to port 3001. If the
  account belongs to more than one organisation, the **Organisation** selector
  switches the active tenant via `poweros_site_org`; billing, dashboard and
  support all follow the selection.
- `/support` lists support tickets and lets the customer create a ticket, reply,
  change status and see internal support replies. It uses `support_tickets` and
  `support_ticket_messages`, scoped to the active organisation.
- `/sitemap.xml`, `/robots.txt`, `/opengraph-image` and `/icon` are generated.
  Organization, SoftwareApplication and FAQPage JSON-LD is embedded, and
  optional Plausible analytics is enabled by setting `NEXT_PUBLIC_PLAUSIBLE_DOMAIN`.

### Lifecycle scheduler

Trial expiry, T-3/expiry emails and dunning suspensions are triggered by
`POST /api/cron/lifecycle`. Nothing invokes it automatically until a scheduler
is configured:

- Locally, run `pnpm lifecycle:sweep` from the repo root. The script reads
  `CRON_SECRET` and `NEXT_PUBLIC_WEBSITE_URL` from
  `apps/saas-website/.env.local` (or the process environment).
- In GitHub, `.github/workflows/lifecycle-sweep.yml` runs hourly and on demand.
  Set repository variable `POWEROS_WEBSITE_URL` to the public site root and
  repository secret `POWEROS_CRON_SECRET` to the same value as `CRON_SECRET`.
  If either is missing the job logs a warning and does nothing.

**Important:** website signup does not create an ERP `profiles` row. To give
that customer ERP access, either run the SQL below or have them use ERP
`/onboarding` *only if no approved ERP member exists yet* (otherwise it will
create a second company).

```sql
-- Link an existing website owner to ERP on the same organisation.
-- Replace the email.
with u as (
  select id, email,
         coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''),
                  split_part(email, '@', 1)) as full_name
  from auth.users
  where lower(email) = lower('customer@example.com')
),
o as (
  select m.org_id
  from public.organization_members m
  join u on u.id = m.user_id
  where m.role = 'owner'
  limit 1
),
b as (
  select id from public.branches
  where org_id = (select org_id from o) and is_active
  order by created_at
  limit 1
)
insert into public.profiles
  (id, org_id, full_name, role_key, branch_id, is_approved, deactivated)
select u.id, o.org_id, u.full_name, 'owner', b.id, true, false
from u
cross join o
left join b on true
on conflict (id) do update
  set org_id = excluded.org_id,
      role_key = 'owner',
      branch_id = excluded.branch_id,
      is_approved = true,
      deactivated = false;
```

If the website onboarding did not create a branch, insert one first:

```sql
insert into public.branches (org_id, name, code, is_active)
select org_id, 'Main', 'MAIN', true
from public.organization_members
where user_id = (select id from auth.users where lower(email) = lower('customer@example.com'))
  and role = 'owner'
on conflict do nothing;
```

---

## 8. Storefront (port 3000) — shoppers, not staff

`http://localhost:3000/login` has two modes:

- **Sign in** — existing customer account.
- **Create account** — creates a Vision ID for a shopper. It collects full
  name, gender, email, WhatsApp number, date of birth, password and WhatsApp
  opt-in. A database trigger creates/attaches the `customers` row using the
  default/resolved organisation.

Afterward `/my` shows orders, prescriptions and profile. This is for
customers of the optical store, not for creating companies or ERP staff.

---

## 9. Useful verification queries

```sql
-- Organisations and subscription state.
select o.id, o.name, o.plan, o.status, s.status as subscription_status
from public.organizations o
left join public.org_subscriptions s on s.org_id = o.id
order by o.created_at desc;

-- ERP users.
select p.full_name, p.role_key, p.is_approved, p.deactivated,
       o.name as organisation, b.name as branch
from public.profiles p
left join public.organizations o on o.id = p.org_id
left join public.branches b on b.id = p.branch_id
order by p.created_at desc;

-- Pending ERP approvals.
select u.email, p.id, p.full_name
from public.profiles p
join auth.users u on u.id = p.id
where not p.is_approved;

-- Open ERP invitations.
select email, role_key, created_at, expires_at, accepted_at, revoked_at
from public.staff_invitations
order by created_at desc;

-- Platform operators.
select email, role, platform_role, is_active
from public.platform_users
order by created_at desc;
```

---

## 9b. Website onboarding: staff invites and starter catalogue

Steps 3 and 4 of the seven-step website onboarding wizard are now actionable:

1. Sign in at `http://localhost:3003` and open `/onboarding`.
2. In **Team & Roles**, enter a staff email, choose a role, and click **Send invite**.
   - The invite is scoped to the signed-in user's organisation.
   - A durable `staff_invitation` email is queued with a link to
     `http://localhost:3003/auth/signup?email=...&staff=1`.
   - The invited user must sign up with that **exact email**. The signup sets
     `is_staff=true`, joins the inviter's organisation, and creates the ERP
     profile via the existing `sync_auth_to_customer()` trigger. No second
     tenant is created.
3. In **Catalogue**, click **Import starter catalogue** to add eight editable
   sample products. The import runs once per organisation and publishes nothing
   to the website.
4. Open invitations can be reviewed with the SQL in Section 9. Nothing is
   inserted by migrations; both actions require a signed-in user.

---

## 10. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| **“Waiting for approval”** after ERP signup | Normal for self-signup. Approve at `/staff`, or use the SQL fallback in Section 4. |
| **“Confirm your email first”** on `/onboarding` | Confirm the Auth user in Supabase Studio, or disable email confirmation for local dev. |
| **“Organisation creation is by invitation only”** | An approved ERP member already exists. Add staff via `/staff`, or create additional tenants from the platform console. |
| Redirected away from `/platform` after login | No active `platform_users` row for that Auth user, or the user's IP is outside their allowlist. Run the SQL in Section 6; check `/platform/admin` → Edit. |
| Port 3002 shows the ERP console | Expected — the standalone console is retired and forwards to `http://localhost:3001/platform`. |
| **“Your account is in read-only mode”** in the customer portal | The subscription is expired/suspended/cancelled and enforcement is on. Renew at `http://localhost:3003/billing`; an operator can inspect it at `/platform/subscriptions`. |
| `/support` redirects to login | Support tickets are customer-portal features. Sign in at `/auth/login` and complete onboarding first. |
| Organisation selector is missing | It only appears when one Auth account has two or more `organization_members` rows. Switching writes `poweros_site_org` and refreshes dashboard/billing/support. |
| Hourly lifecycle sweep never runs | Check the `POWEROS_WEBSITE_URL` repository variable and `POWEROS_CRON_SECRET` repository secret in GitHub Actions. Run `pnpm lifecycle:sweep` locally to test the same endpoint. |
| Invite email never arrives | Check the service at `http://localhost:4000` and `services/email/.env`. The invitation row is still claimable on next sign-in. |
| Staff invited but still pending | They must sign in with the exact invited email **after** confirming it; the claim runs on first app load. Refresh the page. |
| ERP page shows 404 for `_next/static/*` chunks | Restart the ERP dev server; a stale dev server can serve HTML for chunk URLs. |
| OCR says “not configured” | Expected here: `http://localhost:8000` is not running and PaddleOCR weights are not installed. |
| White screen / Supabase errors | Check the app's `.env.local` points to `https://mbpkfzmruxwsprgrkmwq.supabase.co`. |

---

## 11. What was intentionally not done

- No file under `supabase/seed/` was run.
- No demo owner, staff, customer, product or sale was inserted.
- The only pre-existing data is what the migrations themselves create: the
  default organisation row, default site pages, setting definitions, and three
  subscription plans.
- `supabase/migrations/platform/`, `supabase/migrations/disabled/` and
  superseded intermediate migrations were not applied to this project.
