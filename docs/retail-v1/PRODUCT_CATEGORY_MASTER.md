# Quiker Retail V1 — Product Category Master

> Status: **Implemented.** Source of truth: `public.catalogue_categories`
> (created by `supabase/99_phase99_retail_v1_scope_catalogue_and_routing.sql`),
> mirrored in the frontend `PRODUCT_CATEGORIES` in
> `src/config/businessCatalog.ts`.

The registry is centralised and extensible. It supports parent categories,
subcategories and custom user-defined subcategories. Every entry has a
**canonical ID** (primary key) with English / Hindi / Marathi names. Synonyms
collapse to one canonical key (e.g. Curd / Dahi → `dairy_curd`).

---

## 1. Primary Categories (level 1)

| Canonical ID | English | Hindi | Marathi | Default inventory modules |
|--------------|---------|-------|---------|---------------------------|
| `grocery_staples` | Grocery and Staples | किराना एवं राशन | किराणा व रेशन | batch_tracking, expiry_tracking, weight_based_inventory |
| `dairy` | Dairy Products | डेयरी उत्पाद | दुग्धजन्य पदार्थ | batch_tracking, expiry_tracking, fefo, volume_based_inventory |
| `snacks_namkeen` | Snacks and Namkeen | स्नैक्स एवं नमकीन | स्नॅक्स व नमकीन | batch_tracking, expiry_tracking |
| `packaged_food` | Packaged and Ready-to-Eat Food | पैकेज्ड एवं तैयार खाद्य | पॅकेज्ड व तयार अन्न | batch_tracking, expiry_tracking, fefo |
| `confectionery` | Chocolates and Confectionery | चॉकलेट एवं कन्फेक्शनरी | चॉकलेट व मिठाई | batch_tracking, expiry_tracking |
| `beverages` | Beverages | पेय पदार्थ | पेय पदार्थ | batch_tracking, expiry_tracking |
| `frozen_food` | Frozen Food and Ice Cream | फ्रोज़न फूड एवं आइस क्रीम | फ्रोझन फूड व आइस्क्रीम | batch_tracking, expiry_tracking, fefo |
| `personal_care` | Personal Care | व्यक्तिगत देखभाल | वैयक्तिक काळजी | batch_tracking, expiry_tracking |
| `home_care` | Home Care and Cleaning | घरेलू देखभाल एवं सफाई | घरगुती काळजी व स्वच्छता | barcode_scanner |
| `baby_care` | Baby Care | शिशु देखभाल | बाळ काळजी | batch_tracking, expiry_tracking |
| `retail_essentials` | Other Retail Essentials | अन्य खुदरा आवश्यक वस्तुएँ | इतर किरकोळ आवश्यक वस्तू | barcode_scanner |
| `custom_category` | Custom Category | कस्टम श्रेणी | सानुकूल श्रेणी | — |

---

## 2. Subcategories (level 2)

### 2.1 Grocery and Staples (`grocery_staples`)

Packaged Rice, Packaged Wheat Flour, Atta, Maida, Besan, Suji, Packaged Dal,
Packaged Pulses, Poha, Sabudana, Packaged Sugar, Packaged Salt, Edible Oil, Ghee,
Packaged Spices, Masala Powder, Dry Fruits, Packaged Nuts, Packaged Seeds,
Organic Staples, Instant Flour Mixes.

### 2.2 Dairy Products (`dairy`)

Packaged Milk, Flavoured Milk, Curd, Yogurt, Buttermilk, Lassi, Paneer, Butter,
Cheese, Cream, Milk Powder, Condensed Milk, Shrikhand, Dairy Desserts, Dairy
Beverages, Packaged Ghee.

### 2.3 Snacks and Namkeen (`snacks_namkeen`)

Potato Chips, Namkeen, Bhujia, Extruded Snacks, Popcorn, Biscuits, Cookies,
Crackers, Packaged Khakhra, Packaged Papad, Roasted Snacks, Packaged Chivda,
Packaged Traditional Snacks.

### 2.4 Packaged and Ready-to-Eat Food (`packaged_food`)

Instant Noodles, Pasta, Macaroni, Instant Soup, Ready-to-Eat Meals,
Ready-to-Cook Mixes, Breakfast Cereals, Oats, Muesli, Cornflakes, Packaged Bread,
Packaged Cakes, Packaged Rusk, Jam, Honey, Peanut Butter, Pickles, Ketchup,
Sauces, Mayonnaise, Vinegar, Canned Foods, Instant Breakfast Products,
Packaged Bakery Products, Cooking Ingredients, Baking Ingredients.

### 2.5 Chocolates and Confectionery (`confectionery`)

Chocolates, Chocolate Bars, Candies, Toffees, Chewing Gum, Mints, Chocolate
Spreads, Packaged Sweets, Packaged Energy Bars, Wafer Chocolates.

### 2.6 Beverages (`beverages`)

Soft Drinks, Packaged Fruit Juices, Packaged Drinking Water, Soda, Energy Drinks,
Sports Drinks, Packaged Tea, Instant Tea, Coffee Powder, Instant Coffee,
Flavoured Drink Powder, Health Drink Powder, Packaged Coconut Water, Fruit Syrups,
Fruit Concentrates.

### 2.7 Frozen Food and Ice Cream (`frozen_food`)

Packaged Ice Cream, Ice Cream Tubs, Frozen Peas, Frozen Corn, Frozen Vegetables,
Frozen French Fries, Frozen Nuggets, Frozen Paratha, Frozen Samosa, Frozen Momos,
Other Packaged Frozen Foods.

### 2.8 Personal Care (`personal_care`)

Bath Soap, Handwash, Shampoo, Conditioner, Hair Oil, Toothpaste, Toothbrush,
Mouthwash, Face Wash, Face Cream, Body Lotion, Talcum Powder, Deodorants,
Shaving Cream, Razors, Sanitary Pads, Hair Colour, Personal Hygiene Products,
Basic Cosmetics.

### 2.9 Home Care and Cleaning (`home_care`)

Washing Powder, Detergent Liquid, Washing Soap, Fabric Conditioner, Dishwash Bars,
Dishwash Liquid, Floor Cleaner, Toilet Cleaner, Glass Cleaner, Cleaning Brushes,
Scrub Pads, Tissue Paper, Paper Napkins, Garbage Bags, Air Fresheners,
Mosquito Repellents, Incense Sticks, Packaged Candles, Packaged Matchboxes,
Household Cleaning Accessories.

### 2.10 Baby Care (`baby_care`)

Baby Diapers, Baby Wipes, Baby Soap, Baby Shampoo, Baby Oil, Packaged Baby Food,
Baby Cereals, Infant Formula, Baby Lotion, Baby Hygiene Products.

### 2.11 Other Retail Essentials (`retail_essentials`)

Packaged Pet Food, Packaged Pet Treats, Aluminium Foil, Cling Film,
Disposable Cups, Disposable Plates, Food Storage Bags, Packaged Kitchen
Accessories, Branded Water Bottles, Branded Stationery, Packaged Batteries,
Other Packaged Daily Essentials.

> Every subcategory row in the database also stores its Hindi and Marathi name
> (columns `name_hi`, `name_mr`) and a stable canonical key such as
> `dairy_curd`, `grocery_atta`, `bev_soft_drinks`.

---

## 3. Category-Specific Inventory Behaviour

All categories use one common inventory and POS engine; optional attributes are
enabled when applicable.

| Category | Behaviour |
|----------|-----------|
| Dairy | Batch tracking, expiry date, manufacturing date, FEFO selection (cold-storage info optional) |
| Grocery | Pack quantity, weight and volume, MRP, batch/expiry when applicable |
| Packaged Food | Batch, manufacturing date, expiry, package size, food-label metadata when available |
| Frozen Food | Batch, expiry, storage requirements, FEFO |
| Personal Care | Batch when applicable, expiry when applicable, package size, variants |
| Home Care | Package quantity, package size, optional mfg/expiry metadata |
| Baby Care | Variants, pack quantity, batch/expiry when applicable |
| Wholesale | Piece, packet, box, carton, case, authorised unit conversion, wholesale tiers |

Expiry dates are never required for every product, and existing inventory features
used by legacy businesses are never disabled.

---

## 4. Mixed-Category POS Billing

One sale can combine products from multiple enabled categories (e.g. Milk, Rice,
Biscuits, Toothpaste, Washing Powder, Ice Cream) on a single invoice. The existing
POS preserves fast barcode scanning, manual search, quantity editing, unit
conversion, multiple payment methods, discounts, validated tax, thermal receipt,
A4 PDF invoice, cash/UPI/credit payments, returns, atomic stock deduction and
FEFO selection. Retries never produce duplicate sales, and adding categories
never introduces incorrect stock deductions.

---

## 5. Dashboard & Category Reports

Reports scope to the authorised business and reflect real records (no hardcoded
samples): today's sales, total products/stock, stock valuation, low/expiring/
expired items, fast/slow movers, best-selling brands, category-wise sales/profit/
inventory, supplier purchases, outstanding customer credit, expenses,
payment-method breakdown and branch-wise reports.

---

## 6. Implementation Status

- **Implemented:** registry tables + seeds, frontend sync, category-driven module
  defaults, category-aware search in the wizard, dashboard category reports.
- **Planned:** category dependency checks before archiving (rules exist in
  settings; automated dependency audit is planned).
- **Pending/manual:** seeding additional manufacturer category mappings into the
  global catalogue.
