import {
  BarcodeLookupContext,
  ProviderLookupResult,
  StandardProductResponse,
} from '../../../types/barcode.js';
import { BaseBarcodeProviderAdapter } from './baseAdapter.js';
import { ProviderQuotaConfig } from '../rateLimiter.js';

/**
 * Derives likely 10/11-digit FDA NDC strings from an FDA-style UPC-A (prefix 3...)
 * or GS1 GTIN-14 containing embedded FDA NDC.
 */
export function extractFdaNdcCandidates(candidates: string[]): string[] {
  const ndcs = new Set<string>();
  for (const raw of candidates) {
    const digits = raw.replace(/\D/g, '');
    let core10: string | null = null;
    if (digits.length === 12 && digits.startsWith('3')) {
      core10 = digits.slice(1, 11);
    } else if (digits.length === 13 && digits.startsWith('03')) {
      core10 = digits.slice(2, 12);
    } else if (digits.length === 14 && (digits.startsWith('003') || digits.startsWith('103') || digits.startsWith('203'))) {
      core10 = digits.slice(3, 13);
    }
    if (core10 && core10.length === 10) {
      // Standard 10-digit FDA hyphenation splits: 4-4-2, 5-3-2, 5-4-1
      ndcs.add(`${core10.slice(0, 4)}-${core10.slice(4, 8)}-${core10.slice(8, 10)}`);
      ndcs.add(`${core10.slice(0, 5)}-${core10.slice(5, 8)}-${core10.slice(8, 10)}`);
      ndcs.add(`${core10.slice(0, 5)}-${core10.slice(5, 9)}-${core10.slice(9, 10)}`);
    }
  }
  return Array.from(ndcs);
}

export class OpenFdaNdcAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('openfda_ndc');
  }

  private getApiKey(): string {
    return (process.env.OPENFDA_API_KEY || '').trim();
  }

  protected isConfigured(): boolean {
    return process.env.BARCODE_ENABLE_OPENFDA !== 'false';
  }

  protected getQuotaConfig(): ProviderQuotaConfig {
    return {
      perMinuteLimit: 240,
      dailyLimit: this.getApiKey() ? 120000 : 1000,
      monthlyLimit: null,
    };
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const ndcCandidates = extractFdaNdcCandidates(ctx.parsed.lookupCandidates);
    if (ndcCandidates.length === 0) {
      return { providerId: this.id, found: false, product: null, latencyMs: 0 };
    }

    const key = this.getApiKey();
    const searchExpr = ndcCandidates.map((n) => `packaging.package_ndc:"${n}"`).join('+OR+');
    const url =
      `https://api.fda.gov/drug/ndc.json?search=${encodeURIComponent(searchExpr)}&limit=1` +
      (key ? `&api_key=${encodeURIComponent(key)}` : '');

    const res = await this.fetchJsonWithPolicy(url, { skipQuotaConsumeOn404: true });
    if (!res.ok) {
      return { providerId: this.id, found: false, product: null, latencyMs: res.latencyMs, httpStatus: res.status, error: res.error };
    }

    const normalized = this.normalizeResponse(res.data, ctx);
    return {
      providerId: this.id,
      found: Boolean(normalized),
      product: normalized,
      latencyMs: res.latencyMs,
      httpStatus: res.status,
    };
  }

  normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null {
    const payload = raw as {
      results?: Array<{
        brand_name?: string;
        generic_name?: string;
        labeler_name?: string;
        dosage_form?: string;
        route?: string[];
        product_type?: string;
        product_ndc?: string;
        active_ingredients?: Array<{ name?: string; strength?: string }>;
        packaging?: Array<{ package_ndc?: string; description?: string }>;
      }>;
    } | null;

    const item = payload?.results?.[0];
    if (!item) return null;
    const name = (item.brand_name || item.generic_name || '').trim();
    if (!name) return null;

    const barcode = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const out = this.createBaseProduct(barcode);
    out.product_name = item.generic_name && item.brand_name && item.generic_name !== item.brand_name
      ? `${item.brand_name} (${item.generic_name})`
      : name;
    out.brand = (item.labeler_name || '').trim();
    out.manufacturer = (item.labeler_name || '').trim();
    out.category = item.product_type || 'Medical & Pharmaceutical';
    out.description = item.packaging?.[0]?.description || item.dosage_form || '';
    out.quantity = item.packaging?.[0]?.description || '';
    out.unit = item.dosage_form || 'Pack';
    out.country = 'United States';
    out.ingredients = (item.active_ingredients || [])
      .map((a) => [a.name, a.strength].filter(Boolean).join(' '))
      .filter(Boolean);
    out.attributes = {
      product_ndc: item.product_ndc || '',
      package_ndc: item.packaging?.[0]?.package_ndc || '',
      dosage_form: item.dosage_form || '',
      route: item.route || [],
      clinical_notice: 'Informational reference only; not validated for standalone clinical use.',
    };
    out.source_url = item.product_ndc
      ? `https://api.fda.gov/drug/ndc.json?search=product_ndc:${encodeURIComponent(item.product_ndc)}`
      : 'https://open.fda.gov/apis/drug/ndc/';
    return out;
  }
}

export class DailyMedAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('dailymed');
  }

  protected isConfigured(): boolean {
    return process.env.BARCODE_ENABLE_DAILYMED !== 'false';
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const ndcCandidates = extractFdaNdcCandidates(ctx.parsed.lookupCandidates);
    if (ndcCandidates.length === 0) {
      return { providerId: this.id, found: false, product: null, latencyMs: 0 };
    }

    const firstNdc = ndcCandidates[0];
    const url = `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?ndc=${encodeURIComponent(firstNdc)}&pagesize=1`;
    const res = await this.fetchJsonWithPolicy(url, { skipQuotaConsumeOn404: true });

    if (!res.ok) {
      return { providerId: this.id, found: false, product: null, latencyMs: res.latencyMs, httpStatus: res.status, error: res.error };
    }

    const normalized = this.normalizeResponse(res.data, ctx);
    return {
      providerId: this.id,
      found: Boolean(normalized),
      product: normalized,
      latencyMs: res.latencyMs,
      httpStatus: res.status,
    };
  }

  normalizeResponse(raw: unknown, ctx: BarcodeLookupContext): StandardProductResponse | null {
    const payload = raw as {
      data?: Array<{ setid?: string; title?: string; published_date?: string }>;
    } | null;

    const entry = payload?.data?.[0];
    if (!entry || !entry.title || !entry.title.trim()) return null;

    const barcode = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const out = this.createBaseProduct(barcode);
    out.product_name = entry.title.trim();
    out.category = 'Medical & Pharmaceutical';
    out.country = 'United States';
    out.unit = 'Pack';
    out.source_url = entry.setid
      ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(entry.setid)}`
      : 'https://dailymed.nlm.nih.gov/';
    out.attributes = {
      setid: entry.setid || '',
      published_date: entry.published_date || '',
    };
    return out;
  }
}
