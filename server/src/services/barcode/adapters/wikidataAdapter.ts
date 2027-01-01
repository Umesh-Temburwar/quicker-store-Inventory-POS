import {
  BarcodeLookupContext,
  ProviderLookupResult,
  StandardProductResponse,
} from '../../../types/barcode.js';
import { BaseBarcodeProviderAdapter } from './baseAdapter.js';

export class WikidataAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('wikidata');
  }

  protected isConfigured(): boolean {
    return process.env.BARCODE_ENABLE_WIKIDATA !== 'false';
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    // Only safe ASCII alphanumeric/numeric GTINs are allowed in SPARQL VALUES clause
    const safeCandidates = ctx.parsed.lookupCandidates
      .filter((c) => /^\d{8,14}$/.test(c))
      .slice(0, 4);

    if (safeCandidates.length === 0) {
      return { providerId: this.id, found: false, product: null, latencyMs: 0 };
    }

    const valuesClause = safeCandidates.map((c) => `"${c}"`).join(' ');
    const sparql = `
      SELECT ?item ?itemLabel ?brandLabel ?manufacturerLabel ?countryLabel ?image WHERE {
        VALUES ?gtin { ${valuesClause} }
        ?item wdt:P3962 ?gtin.
        OPTIONAL { ?item wdt:P1716 ?brand. }
        OPTIONAL { ?item wdt:P176 ?manufacturer. }
        OPTIONAL { ?item wdt:P495 ?country. }
        OPTIONAL { ?item wdt:P18 ?image. }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
      } LIMIT 1
    `.trim();

    const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
    const res = await this.fetchJsonWithPolicy(url, {
      headers: { Accept: 'application/sparql-results+json' },
      maxRetries: 0,
    });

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
      results?: {
        bindings?: Array<Record<string, { value?: string }>>;
      };
    } | null;

    const b = payload?.results?.bindings?.[0];
    const label = b?.itemLabel?.value?.trim();
    if (!label || /^Q\d+$/.test(label)) return null;

    const barcode = ctx.parsed.cleanCode || ctx.rawBarcode.trim();
    const out = this.createBaseProduct(barcode);
    out.product_name = label;
    out.brand = b?.brandLabel?.value?.trim() || '';
    out.manufacturer = b?.manufacturerLabel?.value?.trim() || out.brand;
    out.country = b?.countryLabel?.value?.trim() || '';
    out.image_url = b?.image?.value?.trim()?.replace(/^http:\/\//i, 'https://') || '';
    out.source_url = b?.item?.value?.trim() || 'https://www.wikidata.org';
    return out;
  }
}
