# Phase 100: Complete Workspace & Worker Management SQL Migration

**Date**: 2025-01-30  
**Location**: `supabase/migrations/100_phase100_complete_workspace_and_worker_management.sql`

---

## 📋 Overview

This comprehensive Phase 100 migration combines:
- **Part A**: Worker default view calculation & avatar sync fixes
- **Part B**: Complete workspace lifecycle management system

---

## 🎯 Part A: Worker Default View & Avatar Fixes

### Issues Fixed:
1. ✅ New workers landing on Settings page instead of POS/Dashboard
2. ✅ Workers seeing owner's profile photo instead of their own

### What's Included:

#### **A1. Store Workers Table Enhancement**
- Added `avatar_url` column to `store_workers` table
- Stores worker profile photos (≤20 KB)

#### **A2. Worker Default View Function**
- `fn_get_worker_default_view(JSONB)` - Calculates correct landing page
- Priority: pos > online_orders > inventory > udhar > expenses > dashboard

#### **A3. Automatic Default View Assignment**
- Updates existing workers with correct default_redirect_view
- Trigger: `trg_set_worker_default_view` auto-calculates on permission changes

#### **A4. Avatar Sync System**
- `fn_sync_worker_avatar()` - Bidirectional sync between profiles & store_workers
- Triggers ensure avatar consistency across both tables

---

## 🏢 Part B: Complete Workspace Lifecycle Management

### **B1. Lifecycle Status Enum**
7-stage workspace lifecycle:
```
active → inactive → suspended → archived → 
pending_deletion → soft_deleted → permanently_deleted
```

### **B2. Stores Table Enhancements** (25+ new columns)

#### Business Metadata:
- `legal_business_name` - Legal entity name
- `business_description` - Business description
- `display_name` - Display name for branding
- `alternate_contact` - Additional contact number
- `district`, `landmark`, `address_line_2` - Extended location

#### Archive Metadata:
- `archived_at` - Archive timestamp
- `archived_by` - User who archived
- `archive_reason` - Reason for archival

#### Deletion Metadata:
- `deleted_at` - Soft delete timestamp
- `deleted_by` - User who deleted
- `deletion_reason` - Reason for deletion
- `scheduled_purge_at` - Scheduled permanent deletion date (30 days default)

#### Restoration Metadata:
- `restored_at` - Restoration timestamp
- `restored_by` - User who restored

#### Subscription Metadata:
- `subscription_plan` - Current plan (free/pro/business)
- `subscription_status` - Plan status
- `plan_started_at` - Plan start date
- `plan_expires_at` - Plan expiry date

#### Workspace Preferences:
- `is_default_workspace` - Default workspace flag
- `last_accessed_at` - Last access timestamp

#### Cached Counts (Performance):
- `worker_count` - Active workers count
- `branch_count` - Active branches count

#### Lifecycle Status:
- `lifecycle_status` - Current lifecycle stage

### **B3. Branches Table** (New Table)

Complete branch isolation for multi-location businesses:

#### Core Fields:
- `id`, `store_id`, `branch_code`, `name`
- `branch_type` - main/branch/warehouse/dark_store

#### Location:
- `address`, `address_line_2`, `city`, `district`
- `state`, `pincode`, `landmark`

#### Contact:
- `contact_email`, `contact_mobile`
- `manager_id` - Branch manager reference

#### Status:
- `is_default`, `is_active`
- `lifecycle_status` - Branch-level lifecycle
- `opening_date` - Branch opening date

#### Archive/Delete:
- `archived_at`, `archived_by`
- `deleted_at`, `deleted_by`

#### **Row Level Security (RLS)**:
- Users can only view their authorized branches
- Only store owners can manage branches

### **B4. Workspace Lifecycle Audit** (New Table)

`workspace_lifecycle_events` - Complete audit trail:
- `event_type` - created/archived/restored/soft_deleted/etc.
- `old_status`, `new_status` - State transitions
- `performed_by` - Actor who performed action
- `reason` - Reason for action
- `metadata` - Additional JSON metadata

### **B5. Workspace Lifecycle Functions** (5 Functions)

#### 1. `fn_archive_workspace(store_id, user_id, reason)`
- Archives a workspace
- Sets archived_at timestamp
- Logs lifecycle event

#### 2. `fn_restore_workspace(store_id, user_id)`
- Restores archived or soft-deleted workspace
- Clears archive/deletion metadata
- Logs restoration event

#### 3. `fn_soft_delete_workspace(store_id, user_id, reason, recovery_days)`
- Soft-deletes with configurable recovery period (default 30 days)
- Sets scheduled_purge_at timestamp
- Logs deletion event

#### 4. `fn_update_worker_count(store_id)`
- Counts active workers
- Updates cached worker_count

#### 5. `fn_update_branch_count(store_id)`
- Counts active branches
- Updates cached branch_count

### **B6. Automatic Count Sync Triggers**

#### Worker Count Trigger:
- Fires on INSERT/UPDATE/DELETE of store_workers
- Auto-updates stores.worker_count

#### Branch Count Trigger:
- Fires on INSERT/UPDATE/DELETE of branches
- Auto-updates stores.branch_count

---

## 🗄️ Database Schema Summary

### **New Tables:**
1. ✅ `branches` - Branch management with isolation
2. ✅ `workspace_lifecycle_events` - Audit trail

### **Enhanced Tables:**
1. ✅ `stores` - 25+ new columns for workspace management
2. ✅ `store_workers` - Added avatar_url column
3. ✅ `profiles` - Avatar sync triggers

### **New Functions:**
1. ✅ `fn_get_worker_default_view(JSONB)` - Worker landing page
2. ✅ `fn_sync_worker_avatar()` - Avatar bidirectional sync
3. ✅ `fn_archive_workspace(UUID, UUID, TEXT)` - Archive workflow
4. ✅ `fn_restore_workspace(UUID, UUID)` - Restore workflow
5. ✅ `fn_soft_delete_workspace(UUID, UUID, TEXT, INTEGER)` - Soft delete
6. ✅ `fn_update_worker_count(UUID)` - Worker count sync
7. ✅ `fn_update_branch_count(UUID)` - Branch count sync

### **New Triggers:**
1. ✅ `trg_set_worker_default_view` - Auto-set worker landing page
2. ✅ `trg_sync_worker_avatar_from_profiles` - Avatar sync (profiles → workers)
3. ✅ `trg_sync_worker_avatar_from_store_workers` - Avatar sync (workers → profiles)
4. ✅ `trg_sync_worker_count` - Auto-update worker count
5. ✅ `trg_sync_branch_count` - Auto-update branch count

### **New Indexes:**
- `idx_stores_lifecycle_status`
- `idx_stores_archived_at`
- `idx_stores_deleted_at`
- `idx_stores_subscription_plan`
- `idx_stores_last_accessed_at`
- `idx_branches_store_id`
- `idx_branches_lifecycle_status`
- `idx_lifecycle_events_store_id`
- `idx_lifecycle_events_created_at`

---

## 🚀 How To Execute

### **Option 1: Supabase Dashboard (Recommended)**
1. Open: https://pfamoxreojbejufwhgiu.supabase.co
2. Go to **SQL Editor** (left sidebar)
3. Click **New Query**
4. Copy entire content of `100_phase100_complete_workspace_and_worker_management.sql`
5. Click **Run**
6. Wait for "Success" message

### **Option 2: Supabase CLI**
```bash
cd d:\Projects\Quiker-Ecosystem\Quiker-ERP
npx supabase db push
```

---

## ✅ Post-Migration Verification

Run these queries to verify successful migration:

### **1. Check Worker Default View Fix**
```sql
SELECT email, role, default_redirect_view, custom_permissions 
FROM public.profiles 
WHERE is_store_owner = FALSE 
LIMIT 5;
```

**Expected**: All workers should have a valid default_redirect_view (pos/inventory/udhar/etc.)

### **2. Check Avatar Sync**
```sql
SELECT sw.username, sw.avatar_url, p.avatar_url 
FROM public.store_workers sw
LEFT JOIN public.profiles p ON sw.auth_user_id = p.auth_user_id
LIMIT 5;
```

**Expected**: Avatar URLs should match between both tables

### **3. Check Stores Lifecycle Columns**
```sql
SELECT column_name, data_type 
FROM information_schema.columns 
WHERE table_schema = 'public' 
AND table_name = 'stores' 
AND column_name LIKE '%lifecycle%';
```

**Expected**: `lifecycle_status` column exists

### **4. Check Branches Table**
```sql
SELECT table_name 
FROM information_schema.tables 
WHERE table_schema = 'public' 
AND table_name = 'branches';
```

**Expected**: `branches` table exists

### **5. Check Lifecycle Events Table**
```sql
SELECT COUNT(*) FROM public.workspace_lifecycle_events;
```

**Expected**: Table exists and returns a count (0 or more)

### **6. Test Archive Function**
```sql
SELECT public.fn_archive_workspace(
    '<your-store-id>'::UUID, 
    '<your-user-id>'::UUID, 
    'Testing archive function'
);
```

**Expected**: Returns TRUE and workspace is archived

### **7. Check Worker/Branch Counts**
```sql
SELECT code, name, worker_count, branch_count 
FROM public.stores 
WHERE lifecycle_status = 'active'::workspace_lifecycle_status
LIMIT 5;
```

**Expected**: Counts should reflect actual workers and branches

---

## 🎨 Frontend Implementation Next Steps

After running this SQL migration, implement:

### **1. Manage Business Page**
- General Information tab
- Owner & Contact tab
- Address & Location tab
- Business Type & Categories tab
- Branding tab
- Tax & Billing tab
- Inventory Preferences tab
- Regional Settings tab
- Subscription & Usage tab
- Security & Permissions tab
- Workspace Data Management tab
- **Danger Zone** (Archive/Delete actions)

### **2. Manage Branches Page**
- Branch list with cards
- Add Branch form
- Edit Branch modal
- Set Default Branch action
- Assign Manager workflow
- Archive/Restore Branch actions
- Delete Branch confirmation

### **3. Workspace Switcher Component**
- Current business logo & name
- Available workspaces list
- Quick switch functionality
- Create New Business button
- Manage Workspaces link

### **4. Archive/Delete Workflows**
- Multi-step confirmation modals
- Data export option
- Reason selection
- Business name confirmation
- Password/MFA verification

### **5. Restoration Interface**
- Archived Workspaces section
- Restore button
- Recovery period countdown
- Cancel deletion option

---

## ⚠️ Important Notes

### **Safety:**
- ✅ **Additive migration** - Does not delete existing data
- ✅ **IF NOT EXISTS** checks prevent duplicate columns
- ✅ **Transactional** - Wrapped in BEGIN/COMMIT
- ✅ **RLS enabled** - Row-level security enforced

### **Defaults:**
- Recovery period: **30 days** for soft-deleted workspaces
- Subscription plan: **free** for new workspaces
- Branch count: **1** (assumes at least one main branch)
- Worker count: **0** initially

### **Permissions:**
- Only **store owners** can archive/delete workspaces
- Only **owners** can manage branches
- Workers can **view** authorized branches
- **RLS policies** enforce tenant isolation

### **Performance:**
- Cached counts avoid expensive COUNT queries
- Indexes on lifecycle_status for fast filtering
- Indexes on timestamps for sorting

---

## 📊 Data Model

```
stores (enhanced with 25+ columns)
├── lifecycle_status (enum)
├── archived_at, archived_by, archive_reason
├── deleted_at, deleted_by, deletion_reason, scheduled_purge_at
├── restored_at, restored_by
├── subscription_plan, subscription_status
├── worker_count, branch_count (cached)
└── is_default_workspace, last_accessed_at

branches (new table)
├── store_id → stores.id
├── branch_code, name, branch_type
├── address, city, district, state
├── manager_id → auth.users.id
├── lifecycle_status, is_active, is_default
└── archived_at, deleted_at

workspace_lifecycle_events (audit trail)
├── store_id → stores.id
├── branch_id → branches.id (optional)
├── event_type, old_status, new_status
├── performed_by → auth.users.id
└── reason, metadata (JSONB)

store_workers (enhanced)
└── avatar_url (new column)

profiles (enhanced with triggers)
└── default_redirect_view (auto-calculated)
```

---

## 🔄 Lifecycle Flow

```
NEW WORKSPACE
    ↓
[active] ←→ [inactive] → [suspended]
    ↓
[archived] (reversible)
    ↓
[pending_deletion]
    ↓
[soft_deleted] (30-day recovery)
    ↓ (after 30 days)
[permanently_deleted] (irreversible)

RESTORE OPTIONS:
- archived → active
- soft_deleted → active (within 30 days)
- Cancel deletion before purge
```

---

## 📚 Related Documentation

- **Worker Permissions**: `src/lib/permissions.ts`
- **Workspace Types**: `src/types/workspace.ts`
- **Workspace Service**: `src/services/workspaceService.ts`
- **Workspace Context**: `src/context/WorkspaceContext.tsx`

---

## 🎉 Migration Status

**Status**: ✅ **Ready for Execution**  
**Tested**: ⚠️ Requires testing in Supabase environment  
**Reversible**: ✅ Yes (additive changes only)  
**Breaking Changes**: ❌ None  

---

**Migration File**: `100_phase100_complete_workspace_and_worker_management.sql`  
**Lines**: 800+  
**Tables Added**: 2  
**Tables Enhanced**: 3  
**Functions**: 7  
**Triggers**: 5  
**Views**: 0 (optional to add later)

---

**Ready to execute in Supabase! 🚀**
