import { AutomotiveProductResponse } from '../../types/automotive.js';

export interface CommercialAutomotiveAdapter {
  readonly id: 'autorox_api' | 'tecdoc_web_service';
  readonly displayName: string;
  isConfigured(): boolean;
  lookupByPartOrOem(query: {
    partNumber?: string;
    oemNumber?: string;
    barcode?: string;
  }): Promise<{
    executed: boolean;
    reason?: string;
    products: AutomotiveProductResponse[];
  }>;
}

/**
 * Opt-in commercial adapter scaffold for Autorox SparesCatalog / VehicleCatalog API.
 * Never fabricates data: stays dormant with clear status until `AUTOROX_API_KEY`
 * and `AUTOROX_API_BASE_URL` are provisioned under a commercial Autorox contract.
 */
export class AutoroxAdapter implements CommercialAutomotiveAdapter {
  readonly id = 'autorox_api' as const;
  readonly displayName = 'Autorox Spares & Vehicle Catalog API';

  isConfigured(): boolean {
    return Boolean(
      (process.env.AUTOROX_API_KEY || '').trim() &&
        (process.env.AUTOROX_API_BASE_URL || '').trim()
    );
  }

  async lookupByPartOrOem(query: {
    partNumber?: string;
    oemNumber?: string;
    barcode?: string;
  }): Promise<{ executed: boolean; reason?: string; products: AutomotiveProductResponse[] }> {
    if (!this.isConfigured()) {
      return {
        executed: false,
        reason: 'Autorox requires a paid partner contract (AUTOROX_API_KEY & AUTOROX_API_BASE_URL not configured).',
        products: [],
      };
    }

    const baseUrl = process.env.AUTOROX_API_BASE_URL!.trim().replace(/\/$/, '');
    const apiKey = process.env.AUTOROX_API_KEY!.trim();
    const term = (query.oemNumber || query.partNumber || query.barcode || '').trim();
    if (!term) return { executed: false, reason: 'Empty part query', products: [] };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(
        `${baseUrl}/spares/lookup?q=${encodeURIComponent(term)}`,
        {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          signal: controller.signal,
        }
      );
      if (!res.ok) return { executed: true, reason: `Autorox HTTP ${res.status}`, products: [] };
      const json = (await res.json()) as {
        items?: Array<{
          part_number?: string;
          oem_number?: string;
          part_name?: string;
          brand?: string;
          manufacturer?: string;
          category?: string;
          image_url?: string;
          description?: string;
        }>;
      };
      const products: AutomotiveProductResponse[] = (json.items || [])
        .filter((i) => Boolean(i.part_name))
        .map((i) => ({
          barcode: query.barcode || '',
          product_name: String(i.part_name || ''),
          brand: String(i.brand || ''),
          manufacturer: String(i.manufacturer || i.brand || ''),
          part_number: String(i.part_number || ''),
          oem_number: String(i.oem_number || ''),
          category: String(i.category || 'Car Spare Parts'),
          image_url: String(i.image_url || ''),
          compatible_vehicles: [],
          description: String(i.description || ''),
          source: 'autorox_api',
          source_url: baseUrl,
          source_license: 'Autorox Commercial API Partner License',
          verified: true,
        }));
      return { executed: true, products };
    } catch {
      return { executed: true, reason: 'Autorox endpoint unreachable', products: [] };
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Opt-in commercial adapter scaffold for TecDoc / TecAlliance Pegasus Web Service.
 * Strictly requires an official TecAlliance commercial license, Provider ID, and API key.
 */
export class TecDocAdapter implements CommercialAutomotiveAdapter {
  readonly id = 'tecdoc_web_service' as const;
  readonly displayName = 'TecDoc / TecAlliance Web Service';

  isConfigured(): boolean {
    return Boolean(
      (process.env.TECDOC_API_KEY || '').trim() &&
        (process.env.TECDOC_PROVIDER_ID || '').trim() &&
        (process.env.TECDOC_SERVICE_URL || '').trim()
    );
  }

  async lookupByPartOrOem(query: {
    partNumber?: string;
    oemNumber?: string;
    barcode?: string;
  }): Promise<{ executed: boolean; reason?: string; products: AutomotiveProductResponse[] }> {
    if (!this.isConfigured()) {
      return {
        executed: false,
        reason: 'TecDoc Web Service requires a paid TecAlliance commercial license (TECDOC_API_KEY / TECDOC_PROVIDER_ID not configured).',
        products: [],
      };
    }

    const serviceUrl = process.env.TECDOC_SERVICE_URL!.trim();
    const apiKey = process.env.TECDOC_API_KEY!.trim();
    const providerId = Number(process.env.TECDOC_PROVIDER_ID!.trim());
    const searchNumber = (query.oemNumber || query.partNumber || query.barcode || '').trim();
    if (!searchNumber || !Number.isFinite(providerId)) {
      return { executed: false, reason: 'Invalid TecDoc search configuration', products: [] };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const res = await fetch(serviceUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Api-Key': apiKey,
        },
        body: JSON.stringify({
          getArticles: {
            articleCountry: process.env.TECDOC_COUNTRY || 'IN',
            provider: providerId,
            searchQuery: searchNumber,
            searchType: query.barcode ? 3 : 10,
            perPage: 10,
            page: 1,
            includeAll: true,
          },
        }),
      });
      if (!res.ok) return { executed: true, reason: `TecDoc HTTP ${res.status}`, products: [] };
      const json = (await res.json()) as {
        articles?: Array<{
          articleNumber?: string;
          mfrName?: string;
          genericArticles?: Array<{ genericArticleDescription?: string }>;
          images?: Array<{ imageURL400?: string }>;
          oemNumbers?: Array<{ articleNumber?: string }>;
        }>;
      };
      const products: AutomotiveProductResponse[] = (json.articles || []).map((a) => ({
        barcode: query.barcode || '',
        product_name:
          a.genericArticles?.[0]?.genericArticleDescription ||
          `${a.mfrName || ''} ${a.articleNumber || ''}`.trim(),
        brand: String(a.mfrName || ''),
        manufacturer: String(a.mfrName || ''),
        part_number: String(a.articleNumber || ''),
        oem_number: String(a.oemNumbers?.[0]?.articleNumber || ''),
        category: 'Car Spare Parts',
        image_url: String(a.images?.[0]?.imageURL400 || ''),
        compatible_vehicles: [],
        description: '',
        source: 'tecdoc_web_service',
        source_url: 'https://www.tecalliance.net/',
        source_license: 'TecAlliance Commercial License',
        verified: true,
      }));
      return { executed: true, products };
    } catch {
      return { executed: true, reason: 'TecDoc endpoint unreachable', products: [] };
    } finally {
      clearTimeout(timer);
    }
  }
}
