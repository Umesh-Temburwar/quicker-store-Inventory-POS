# Quicker Ecosystem — Four-App Quick-Commerce Architecture

> **Tagline:** *Faster Shopping. Smarter Living.*
> **Registered Single Active Store:** `Yogeshwari Dairy Products` (**Store ID:** `YOGESHWARI_MAIN`)
> **Pre-Launch Brand Check Note:** Before commercial launch, verify trademark and domain availability for **Quicker** due to phonetic similarity with the existing Indian brand **Quikr**.

## Complete 4-App Ecosystem & Repositories

| Application | Brand Name | Repository | Handle / Role |
| :--- | :--- | :--- | :--- |
| **Customer Shopping App** | **Quicker** | `quicker-customer` | Storefront, Cart & Order Tracking |
| **Inventory & POS App (This Repo)** | **Quicker Store** (`quickerstore`) | `quicker-store-Inventory-POS` | Store Partner Platform (`QUICKER_MAIN`) |
| **Delivery Rider App** | **Quicker Partner** | `quicker-partner` | Pickup, Live GPS, OTP Delivery & COD |
| **Super Admin Platform** | **Quicker Control** | `quicker-control` | Platform Monitoring, Stores, Riders & Settlements |
| **Shared API Gateway** | **Quicker Backend** | `quicker-backend` | Express `/api/v1` + Supabase Integration |

## System Overview

The **Quicker** ecosystem uses a **single Supabase PostgreSQL database** and the **Quicker Backend (`quicker-backend`)** serving all four independently deployed applications:

```mermaid
flowchart LR
    C["1. Quicker (quicker-customer)"] -->|REST + JWT| API["Quicker Backend (/api/v1)"]
    S["2. Quicker Store (quicker-store)"] -->|REST + JWT| API
    R["3. Quicker Partner (quicker-partner)"] -->|REST + JWT| API
    A["4. Quicker Control (quicker-control)"] -->|REST + JWT| API

    C -->|Scoped Read/Realtime| DB[("Single Supabase PostgreSQL + Auth + Realtime")]
    S -->|Counter POS + Orders Realtime| DB
    API -->|Service Role / Validated RPCs| DB
```

## Clear Application Boundaries

| Application | Primary Users | Owned Workflows | Explicitly Excluded |
| :--- | :--- | :--- | :--- |
| **1. Customer App** | Shoppers | Catalogue browsing, cart reservation (`5 min` TTL), checkout, order tracking, cancellation | Staff POS, cost prices, rider fleet |
| **2. Store Partner App** (this repo) | Owner, Store Admin, Manager, Cashier, Inventory Staff, Packer | POS billing (`fn_complete_sale_atomic`), FEFO batches, barcode stock-in, Udhar Khata, order accept/pick/pack/dispatch, live rider assignment | Global Super Admin cross-portal controls, Rider personal earnings app |
| **3. Delivery Rider App** | `delivery_boy` | Online/offline duty toggle, assigned deliveries, pickup confirmation, GPS pings, OTP-verified delivery completion & COD capture | Unassigned order PII, store inventory edits |
| **4. Super Admin Portal** | `super_admin` | Store status/zone override, rider cash settlements, revenue/inventory analytics, customer summary, global settings, `audit_logs` | Counter POS billing |
