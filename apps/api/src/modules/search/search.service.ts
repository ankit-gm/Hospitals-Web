import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PublicSearchResultDto, SupportedLocale } from '@hospital-website/shared';

export interface IndexedSearchDocument {
  id: string;
  locale: SupportedLocale;
  type: PublicSearchResultDto['type'];
  slug: string;
  title: string;
  subtitle: string;
  keywords: string;
  href: string;
}

const ALLOWED_SEARCH_TYPES = new Set([
  'all',
  'department',
  'doctor',
  'service',
  'package',
  'blog',
  'faq',
]);

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);
  private readonly memoryIndex = new Map<SupportedLocale, IndexedSearchDocument[]>();
  private readonly configuredIndexes = new Set<string>();

  constructor(private readonly configService: ConfigService) {}

  getMode(): 'meilisearch' | 'memory' {
    return this.configService.get<string>('SEARCH_MODE', 'memory') === 'meilisearch'
      ? 'meilisearch'
      : 'memory';
  }

  async indexLocaleDocuments(
    locale: SupportedLocale,
    documents: IndexedSearchDocument[],
  ): Promise<void> {
    this.memoryIndex.set(locale, documents);

    if (this.getMode() !== 'meilisearch') {
      return;
    }

    const host = this.configService.get<string>('MEILI_HOST', 'http://localhost:7700');
    const apiKey = this.configService.get<string>('MEILI_MASTER_KEY', '');
    const indexName = `hospital_catalog_${locale}`;

    try {
      const headers = {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      };
      if (!this.configuredIndexes.has(indexName)) {
        await fetch(`${host}/indexes/${indexName}/settings/filterable-attributes`, {
          method: 'PUT',
          headers,
          body: JSON.stringify(['type']),
          signal: AbortSignal.timeout(2500),
        });
        this.configuredIndexes.add(indexName);
      }
      await fetch(`${host}/indexes/${indexName}/documents?primaryKey=docKey`, {
        method: 'POST',
        headers,
        body: JSON.stringify(
          documents.map((doc) => ({
            ...doc,
            docKey: `${doc.type}_${doc.id}`,
          })),
        ),
        signal: AbortSignal.timeout(2500),
      });
    } catch (err) {
      this.logger.warn(`Meilisearch indexing failed, memory fallback active: ${(err as Error).message}`);
    }
  }

  async search(
    query: string,
    locale: SupportedLocale,
    type: string = 'all',
  ): Promise<PublicSearchResultDto[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const safeType = ALLOWED_SEARCH_TYPES.has(type) ? type : 'all';

    if (this.getMode() === 'meilisearch') {
      const host = this.configService.get<string>('MEILI_HOST', 'http://localhost:7700');
      const apiKey = this.configService.get<string>('MEILI_MASTER_KEY', '');
      const indexName = `hospital_catalog_${locale}`;
      try {
        const res = await fetch(`${host}/indexes/${indexName}/search`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            q: trimmed,
            limit: 20,
            ...(safeType !== 'all' ? { filter: `type = "${safeType}"` } : {}),
          }),
          signal: AbortSignal.timeout(2000),
        });
        if (res.ok) {
          const payload = (await res.json()) as { hits?: IndexedSearchDocument[] };
          if (payload.hits) {
            return payload.hits.map((h) => ({
              type: h.type,
              id: h.id,
              slug: h.slug,
              title: h.title,
              subtitle: h.subtitle,
              href: h.href,
            }));
          }
        }
      } catch (err) {
        this.logger.warn(`Meilisearch query failed, falling back to memory search: ${(err as Error).message}`);
      }
    }

    const docs = this.memoryIndex.get(locale) ?? [];
    const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);

    return docs
      .filter((doc) => safeType === 'all' || doc.type === safeType)
      .map((doc) => {
        const haystack = `${doc.title} ${doc.subtitle} ${doc.keywords}`.toLowerCase();
        let score = 0;
        for (const token of tokens) {
          if (doc.title.toLowerCase().includes(token)) score += 3;
          else if (haystack.includes(token)) score += 1;
        }
        return { doc, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)
      .map(({ doc }) => ({
        type: doc.type,
        id: doc.id,
        slug: doc.slug,
        title: doc.title,
        subtitle: doc.subtitle,
        href: doc.href,
      }));
  }
}
