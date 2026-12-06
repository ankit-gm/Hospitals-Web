import crypto from 'node:crypto';
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, GlobalAfterChangeHook } from 'payload';

async function dispatchCmsSync(payload: Record<string, unknown>): Promise<void> {
  const bffUrl = process.env.BFF_INTERNAL_URL || 'http://localhost:4100/api/v1';
  const webUrl = process.env.WEB_ORIGIN || 'http://localhost:3100';
  const webhookSecret = process.env.CMS_WEBHOOK_SECRET || 'dev-cms-webhook-secret-change-me';
  const revalidateSecret = process.env.REVALIDATE_SECRET || 'dev-revalidate-secret-change-me';

  const body = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', webhookSecret).update(body).digest('hex');

  await Promise.allSettled([
    fetch(`${bffUrl}/public/cms-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-cms-signature': signature,
      },
      body,
    }),
    fetch(`${webUrl}/api/revalidate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-revalidate-secret': revalidateSecret,
      },
      body,
    }),
  ]);
}

export function createCollectionSyncHook(entityType: string): CollectionAfterChangeHook {
  return async ({ doc }) => {
    if (process.env.SKIP_CMS_WEBHOOKS === 'true') {
      return doc;
    }
    await dispatchCmsSync({
      event: 'upsert',
      entityType,
      id: doc.id,
      slug: doc.slug ?? doc.id,
      timestamp: new Date().toISOString(),
    });
    return doc;
  };
}

export function createCollectionDeleteHook(entityType: string): CollectionAfterDeleteHook {
  return async ({ doc }) => {
    if (process.env.SKIP_CMS_WEBHOOKS === 'true') {
      return doc;
    }
    await dispatchCmsSync({
      event: 'delete',
      entityType,
      id: doc.id,
      slug: doc.slug ?? doc.id,
      timestamp: new Date().toISOString(),
    });
    return doc;
  };
}

export const hospitalSettingsSyncHook: GlobalAfterChangeHook = async ({ doc }) => {
  if (process.env.SKIP_CMS_WEBHOOKS === 'true') {
    return doc;
  }
  await dispatchCmsSync({
    event: 'upsert',
    entityType: 'hospital-settings',
    id: 'default',
    slug: 'hospital-settings',
    timestamp: new Date().toISOString(),
  });
  return doc;
};
