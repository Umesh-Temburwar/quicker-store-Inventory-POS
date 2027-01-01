import {
  BarcodeLookupContext,
  ProviderLookupResult,
  StandardProductResponse,
} from '../../../types/barcode.js';
import { BaseBarcodeProviderAdapter } from './baseAdapter.js';

export class OpenLibraryAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('open_library');
  }

  protected isConfigured(): boolean {
    return true;
  }

  protected isEnabledByDefault(): boolean {
    return process.env.BARCODE_ENABLE_OPEN_LIBRARY === 'true';
  }

  protected isCommercialUseApproved(): boolean {
    return process.env.BARCODE_ENABLE_OPEN_LIBRARY === 'true';
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const isbn = ctx.parsed.isbn13 || ctx.parsed.isbn10 || ctx.parsed.cleanCode;
    const bibkey = `ISBN:${encodeURIComponent(isbn)}`;
    const url = `https://openlibrary.org/api/books?bibkeys=${bibkey}&format=json&jscmd=data`;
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
    if (!raw || typeof raw !== 'object') return null;
    const recordMap = raw as Record<string, Record<string, unknown>>;
    const firstKey = Object.keys(recordMap)[0];
    const book = firstKey ? recordMap[firstKey] : null;
    if (!book || typeof book.title !== 'string' || !book.title.trim()) return null;

    const barcode = ctx.parsed.isbn13 || ctx.parsed.isbn10 || ctx.parsed.cleanCode;
    const out = this.createBaseProduct(barcode);
    out.product_name = book.title.trim();
    const authors = Array.isArray(book.authors)
      ? book.authors.map((a: { name?: string }) => a?.name).filter(Boolean).join(', ')
      : '';
    const publishers = Array.isArray(book.publishers)
      ? book.publishers.map((p: { name?: string }) => p?.name).filter(Boolean).join(', ')
      : '';
    const subjects = Array.isArray(book.subjects)
      ? book.subjects.map((s: { name?: string }) => s?.name).filter(Boolean).slice(0, 4)
      : [];

    out.brand = authors || publishers || '';
    out.manufacturer = publishers || authors || '';
    out.category = 'Books & Publications';
    out.unit = 'Piece';
    out.description = authors ? `Author(s): ${authors}` : '';
    const cover = book.cover as { large?: string; medium?: string; small?: string } | undefined;
    out.image_url = cover?.large || cover?.medium || cover?.small || '';
    out.source_url = typeof book.url === 'string' ? book.url : `https://openlibrary.org/isbn/${encodeURIComponent(barcode)}`;
    if (subjects.length > 0) {
      out.attributes = { subjects: subjects as string[] };
    }
    return out;
  }
}

export class GoogleBooksAdapter extends BaseBarcodeProviderAdapter {
  constructor() {
    super('google_books');
  }

  private getApiKey(): string {
    return (process.env.GOOGLE_BOOKS_API_KEY || '').trim();
  }

  protected isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  protected isEnabledByDefault(): boolean {
    return Boolean(this.getApiKey()) && process.env.GOOGLE_BOOKS_COMMERCIAL_APPROVED === 'true';
  }

  protected isCommercialUseApproved(): boolean {
    return process.env.GOOGLE_BOOKS_COMMERCIAL_APPROVED === 'true';
  }

  async lookupBarcode(ctx: BarcodeLookupContext): Promise<ProviderLookupResult> {
    const key = this.getApiKey();
    const isbn = ctx.parsed.isbn13 || ctx.parsed.isbn10 || ctx.parsed.cleanCode;
    const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}&key=${encodeURIComponent(key)}`;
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
    const payload = raw as { items?: Array<{ volumeInfo?: Record<string, unknown>; selfLink?: string }> } | null;
    const item = payload?.items?.[0];
    const info = item?.volumeInfo;
    if (!info || typeof info.title !== 'string' || !info.title.trim()) return null;

    const barcode = ctx.parsed.isbn13 || ctx.parsed.isbn10 || ctx.parsed.cleanCode;
    const out = this.createBaseProduct(barcode);
    out.product_name = info.title.trim();
    const authors = Array.isArray(info.authors) ? (info.authors as string[]).join(', ') : '';
    const publisher = typeof info.publisher === 'string' ? info.publisher.trim() : '';
    const categories = Array.isArray(info.categories) ? (info.categories as string[]) : [];
    const imageLinks = info.imageLinks as { thumbnail?: string; smallThumbnail?: string } | undefined;

    out.brand = publisher || authors;
    out.manufacturer = publisher;
    out.category = categories[0] || 'Books & Publications';
    out.description = typeof info.description === 'string' ? info.description.slice(0, 500) : '';
    out.unit = 'Piece';
    out.image_url = (imageLinks?.thumbnail || imageLinks?.smallThumbnail || '').replace(/^http:\/\//i, 'https://');
    out.source_url = typeof info.infoLink === 'string' ? info.infoLink : '';
    return out;
  }
}
