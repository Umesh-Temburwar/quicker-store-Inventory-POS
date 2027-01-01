import {
  BarcodeLookupContext,
  ProviderLookupResult,
  StandardProductResponse,
} from '../../../types/barcode.js';
import { BaseBarcodeProviderAdapter } from './baseAdapter.js';

interface OpenFactsRawProduct {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  generic_name?: string;
  brands?: string;
  categories?: string;
  categories_tags?: string[];
  image_front_url?: string;
  image_url?: string;
  quantity?: string;
  product_quantity?: string | number;
  product_quantity_unit?: string;
  countries?: string;
  manufacturing_places?: string;
  origins?: string;
  ingredients_text?: string;
  ingredients?: Array<{ text?: string }>;
  nutriments?: Record<string, string | number>;
}

interface OpenFactsApiEnvelope {
  status?: number;
  code?: string;
  product?: OpenFactsRawProduct;
}

const OFF_FIELDS =
  'code,product_name,product_name_en,generic_name,brands,categories,image_front_url,image_url,quantity,product_quantity,product_quantity_unit,countries,manufacturing_places,origins,ingredients_text,ingredients,nutriments';

class OpenFactsBaseAdapter extends BaseBarcodeProviderAdapter {
  private readonly host: string;
  private readonly envDisableFlag: string;
  private readonly defaultCategoryName: string;

  constructor(opts: {
    providerId: 'open_food_facts' | 'open_beauty_facts' | 'open_products_facts' | 'open_pet_food_facts';
    host: string;
    envDisableFlag: string;
    defaultCategoryName: string;
  }) {
    super(opts.providerId);
    this.host = opts.host;
    this.envDisableFlag = opts.envDisableFlag;
    this.defaultCategoryName = opts.defaultCategoryName;
  }

  protected isConfigured(): boolean {
    return process.env[this.envDisableFlag] !== 'false';
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const code = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const effectiveHost =
      this.id === 'open_food_facts' && ctx.countryHint?.toUpperCase() === 'IN'
        ? 'https://in.openfoodfacts.org'
        : this.host;

    const url = `${effectiveHost}/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`;
    const res = await this.fetchJsonWithPolicy(url, { skipQuotaConsumeOn404: true });

    if (!res.ok) {
      return {
        providerId: this.id,
        found: false,
        product: null,
        latencyMs: res.latencyMs,
        httpStatus: res.status,
        error: res.error,
      };
    }

    const normalized = this.normalizeResponse(res.data, ctx);
    if (!normalized) {
      return {
        providerId: this.id,
        found: false,
        product: null,
        latencyMs: res.latencyMs,
        httpStatus: res.status,
      };
    }

    return {
      providerId: this.id,
      found: true,
      product: normalized,
      latencyMs: res.latencyMs,
      httpStatus: res.status,
    };
  }

  normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null {
    const envelope = raw as OpenFactsApiEnvelope | null;
    if (!envelope || envelope.status !== 1 || !envelope.product) return null;

    const p = envelope.product;
    const productName = (p.product_name_en || p.product_name || p.generic_name || '').trim();
    if (!productName) return null;

    const barcode = (p.code || ctx.parsed.cleanCode || '').trim();
    const out = this.createBaseProduct(barcode);
    out.product_name = productName;
    out.brand = (p.brands || '').split(',')[0]?.trim() || '';
    out.category =
      (p.categories || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(-1)[0] || this.defaultCategoryName;
    out.description = (p.generic_name || '').trim();

    const img = (p.image_front_url || p.image_url || '').trim();
    if (img.startsWith('http://') || img.startsWith('https://')) {
      out.image_url = img.replace(/^http:\/\//i, 'https://');
    }

    out.manufacturer = (p.manufacturing_places || '').trim();
    out.country = (p.countries || p.origins || '').split(',')[0]?.trim() || '';
    out.quantity = (p.quantity || (p.product_quantity ? `${p.product_quantity}${p.product_quantity_unit || ''}` : '')).trim();
    out.unit = (p.product_quantity_unit || '').trim();

    if (Array.isArray(p.ingredients) && p.ingredients.length > 0) {
      out.ingredients = p.ingredients
        .map((i) => i?.text?.trim() || '')
        .filter(Boolean)
        .slice(0, 30);
    } else if (typeof p.ingredients_text === 'string' && p.ingredients_text.trim()) {
      out.ingredients = p.ingredients_text
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 30);
    }

    if (p.nutriments && typeof p.nutriments === 'object') {
      const compactNutrition: Record<string, string | number> = {};
      const keys = ['energy-kcal_100g', 'proteins_100g', 'carbohydrates_100g', 'sugars_100g', 'fat_100g', 'salt_100g'];
      for (const k of keys) {
        if (p.nutriments[k] !== undefined && p.nutriments[k] !== '') {
          compactNutrition[k] = p.nutriments[k];
        }
      }
      out.nutrition = compactNutrition;
    }

    out.source_url = `${this.host}/product/${encodeURIComponent(barcode)}`;
    return out;
  }
}

export class OpenFoodFactsAdapter extends OpenFactsBaseAdapter {
  constructor() {
    super({
      providerId: 'open_food_facts',
      host: 'https://world.openfoodfacts.org',
      envDisableFlag: 'BARCODE_ENABLE_OPEN_FOOD_FACTS',
      defaultCategoryName: 'Grocery & Food',
    });
  }
}

export class OpenBeautyFactsAdapter extends OpenFactsBaseAdapter {
  constructor() {
    super({
      providerId: 'open_beauty_facts',
      host: 'https://world.openbeautyfacts.org',
      envDisableFlag: 'BARCODE_ENABLE_OPEN_BEAUTY_FACTS',
      defaultCategoryName: 'Cosmetics & Beauty',
    });
  }
}

export class OpenProductsFactsAdapter extends OpenFactsBaseAdapter {
  constructor() {
    super({
      providerId: 'open_products_facts',
      host: 'https://world.openproductsfacts.org',
      envDisableFlag: 'BARCODE_ENABLE_OPEN_PRODUCTS_FACTS',
      defaultCategoryName: 'General Retail',
    });
  }
}

export class OpenPetFoodFactsAdapter extends OpenFactsBaseAdapter {
  constructor() {
    super({
      providerId: 'open_pet_food_facts',
      host: 'https://world.openpetfoodfacts.org',
      envDisableFlag: 'BARCODE_ENABLE_OPEN_PET_FOOD_FACTS',
      defaultCategoryName: 'Pet Food & Animal Care',
    });
  }
}
