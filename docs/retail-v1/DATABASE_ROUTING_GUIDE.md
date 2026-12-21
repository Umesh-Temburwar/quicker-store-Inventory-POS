# Quiker Retail V1 — Database Routing Guide

> Status: **Implemented as readiness only.** Quiker runs on a **single shared
> Supabase database today**. The state-wise routing tables and RPC prepare for
> future sharding without splitting data now.
> Related migration: `supabase/99_phase99_retail_v1_scope_catalogue_and_routing.sql`
> (sections 2 and 8).

The current Supabase implementation is preserved. No new database projects or
free accounts are created automatically.

---

## 1. State Reference: 28 States + 8 Union Territories

Table: `public.indian_states`.

| Column | Type | Notes |
|--------|------|-------|
| `code` | VARCHAR(4) | PK |
| `name` | VARCHAR(100) | |
| `region_type` | VARCHAR(20) | `state` / `union_territory` |
| `sort_order` | INTEGER | |
| `is_active` | BOOLEAN | |
| `created_at` | TIMESTAMPTZ | |

Seeded with 36 rows:

- **28 states:** AP, AR, AS, BR, CT, GA, GJ, HR, HP, JH, KA, KL, MP, MH, MN, ML,
  MZ, NL, OR, PB, RJ, SK, TN, TG, TR, UP, UT, WB
- **8 Union Territories:** AN, CH, DH, DL, JK, LA, LD, PY

The onboarding location selector (`INDIAN_STATES` in
`src/config/businessCatalog.ts`) exposes the same 28 states + 8 UTs.

RLS: readable by `anon` and `authenticated` (active rows only).

---

## 2. Business Database Assignments

Table: `public.business_database_assignments`. Each business has one persisted
routing row.

| Column | Type | Default | Notes |
|--------|------|---------|-------|
| `id` | UUID | gen_random_uuid() | PK |
| `store_id` | UUID | | **UNIQUE**, FK → `stores(id)` |
| `registered_state` | VARCHAR(100) | | |
| `state_code` | VARCHAR(4) | | FK → `indian_states(code)` |
| `city` | VARCHAR(120) | | |
| `assigned_database_id` | VARCHAR(120) | `primary` | |
| `assigned_shard_id` | VARCHAR(120) | `shard-0` | |
| `database_provider` | VARCHAR(60) | `supabase` | |
| `assignment_status` | VARCHAR(24) | `active` | `active` / `pending` / `migrating` / `archived` |
| `is_primary` | BOOLEAN | TRUE | |
| `metadata` | JSONB | `{}` | |
| `created_at` / `updated_at` | TIMESTAMPTZ | NOW() | |

Indexes: state, shard, database. A default assignment is seeded for every existing
business via `INSERT ... SELECT ... ON CONFLICT (store_id) DO NOTHING`.

---

## 3. Routing Resolver RPC

Function: `public.fn_get_business_database_assignment(p_store_id UUID) RETURNS
JSONB` (`SECURITY DEFINER`, `SET search_path = public, pg_temp`).

- Requires `has_business_membership(p_store_id)` or `is_super_admin()`.
- Returns the persisted assignment; if none exists it self-heals by creating one
  from the store's state/city (matching `indian_states.name` → `state_code`).
- Returns `store_id`, `registered_state`, `state_code`, `city`,
  `assigned_database_id`, `assigned_shard_id`, `database_provider`,
  `assignment_status`.

Clients and services route using this **persisted** assignment — never the user's
temporary GPS location.

---

## 4. Routing Strategy

1. **Today (single database):** all existing and new businesses run in the
   `primary` database with `assigned_shard_id = 'shard-0'` and strict tenant
   isolation (RLS + store scoping).
2. **Future (state-specific routing):** set `assigned_database_id` to a per-state
   database handle. The resolver already returns it, so no client contract change
   is required.
3. **Future (capacity-based sharding):** set `assigned_shard_id` per business.
4. **Future providers:** plug in adapters via `database_provider`; existing
   Supabase data is **not** migrated automatically.

Separation rules:

- The global barcode catalogue is logically separate from business transaction
  data.
- All stock and billing records for a business stay in its authoritative
  transaction database.
- The user's temporary GPS location never changes a business's database.

---

## 5. RLS & Access

| Table | Read | Write |
|-------|------|-------|
| `indian_states` | anon + authenticated | — |
| `business_database_assignments` | `has_business_membership(store_id)` or super admin | super admin only (members self-heal via the resolver RPC) |

---

## 6. Free-Tier Performance Notes

Optimisations relevant to routing/catalogue on the free tier: server-side
pagination, indexed barcode lookups, indexed tenant and category queries, local
product caching, incremental catalogue sync, lazy-loaded images, debounced search,
minimal selected columns, cached category registry, batched API requests and
avoiding unnecessary Realtime subscriptions. The entire global catalogue is
**not** replicated into every business database, and no unvalidated concurrency
claims are made.

---

## 7. Implementation Status

- **Implemented:** state reference, assignment table, resolver RPC, RLS, per-business
  backfill.
- **Planned:** executing state-specific routing and capacity-based sharding;
  additional database-provider adapters.
- **Pending/manual:** provisioning any additional databases (not done now).
