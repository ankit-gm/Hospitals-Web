import http from 'node:http';
import { ConfigService } from '@nestjs/config';
import { SearchService } from './search.service';

describe('SearchService (Meilisearch sync, filter allowlist & fallback)', () => {
  it('configures filterable-attributes, indexes documents, and queries Meilisearch when SEARCH_MODE=meilisearch', async () => {
    const requests: Array<{ method: string; url: string; body: any }> = [];

    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        const parsed = raw ? JSON.parse(raw) : null;
        requests.push({ method: req.method || 'GET', url: req.url || '', body: parsed });

        if (req.url?.includes('/search')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              hits: [
                {
                  type: 'doctor',
                  id: 'doc-1',
                  slug: 'dr-marcus-smith',
                  title: 'Dr. Marcus Smith',
                  subtitle: 'Cardiology',
                  href: '/en/doctors/dr-marcus-smith',
                },
              ],
            }),
          );
          return;
        }
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ taskUid: 1 }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const config = {
        get: (key: string, fallback?: string) => {
          if (key === 'SEARCH_MODE') return 'meilisearch';
          if (key === 'MEILI_HOST') return `http://127.0.0.1:${port}`;
          if (key === 'MEILI_MASTER_KEY') return 'test-meili-key';
          return fallback;
        },
      } as unknown as ConfigService;

      const svc = new SearchService(config);
      await svc.indexLocaleDocuments('en', [
        {
          id: 'doc-1',
          locale: 'en',
          type: 'doctor',
          slug: 'dr-marcus-smith',
          title: 'Dr. Marcus Smith',
          subtitle: 'Cardiology',
          keywords: 'heart interventional cardiology',
          href: '/en/doctors/dr-marcus-smith',
        },
      ]);

      const results = await svc.search('Marcus', 'en', 'doctor');
      expect(results).toHaveLength(1);
      expect(results[0]?.slug).toBe('dr-marcus-smith');

      // Blocks injected filter type strings cleanly
      await svc.search('Marcus', 'en', 'doctor" OR id != "');

      const settingsReq = requests.find((r) => r.url.includes('/settings/filterable-attributes'));
      expect(settingsReq).toBeDefined();
      expect(settingsReq?.body).toEqual(['type']);

      const indexReq = requests.find((r) => r.url.includes('/documents'));
      expect(indexReq?.url).toContain('primaryKey=docKey');

      const searchReqs = requests.filter((r) => r.url.includes('/search'));
      expect(searchReqs[0]?.body.filter).toBe('type = "doctor"');
      expect(searchReqs[1]?.body.filter).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('falls back cleanly to in-memory index when Meilisearch host is down', async () => {
    const config = {
      get: (key: string, fallback?: string) => {
        if (key === 'SEARCH_MODE') return 'meilisearch';
        if (key === 'MEILI_HOST') return 'http://127.0.0.1:49997';
        return fallback;
      },
    } as unknown as ConfigService;

    const svc = new SearchService(config);
    await svc.indexLocaleDocuments('en', [
      {
        id: 'dept-1',
        locale: 'en',
        type: 'department',
        slug: 'cardiology',
        title: 'Cardiology',
        subtitle: 'Heart care',
        keywords: 'cardiac',
        href: '/en/departments/cardiology',
      },
    ]);

    const hits = await svc.search('Cardiology', 'en', 'department');
    expect(hits).toHaveLength(1);
    expect(hits[0]?.slug).toBe('cardiology');
  });
});
