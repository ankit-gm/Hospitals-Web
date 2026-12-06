'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { SupportedLocale, getDictionary } from '@hospital-website/shared';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { SessionExpiredError, portalFetch } from '@/lib/portal-client';

export function PrivacyCenterClient({ locale }: { locale: SupportedLocale }) {
  const dict = getDictionary(locale);
  const [consents, setConsents] = useState<Array<Record<string, any>>>([]);
  const [requests, setRequests] = useState<Array<Record<string, any>>>([]);
  const [exportBundle, setExportBundle] = useState<Record<string, unknown> | null>(null);
  const [deletionResult, setDeletionResult] = useState<{
    retentionNotice?: string;
    hmsClinicalRecordsRetainedUnderLaw?: boolean;
  } | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await portalFetch<{
        consents: Array<Record<string, any>>;
        requests: Array<Record<string, any>>;
      }>('/portal/dpdp/overview');
      setConsents(res.consents);
      setRequests(res.requests);
    } catch (err) {
      if (err instanceof SessionExpiredError) setSessionExpired(true);
      else setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleWithdraw = async (purpose: string) => {
    setError(null);
    setStatusMsg(null);
    try {
      await portalFetch('/portal/dpdp/consent/withdraw', {
        method: 'POST',
        body: JSON.stringify({ purpose }),
      });
      setStatusMsg(`Withdrawn consent for ${purpose}`);
      await loadOverview();
    } catch (err) {
      if (err instanceof SessionExpiredError) setSessionExpired(true);
      else setError((err as Error).message);
    }
  };

  const handleExport = async () => {
    setError(null);
    setStatusMsg(null);
    try {
      const res = await portalFetch<{ exportBundle: Record<string, unknown> }>(
        '/portal/dpdp/export',
        { method: 'POST', body: JSON.stringify({}) },
      );
      setExportBundle(res.exportBundle);
      setStatusMsg('Personal data export generated.');
      await loadOverview();
    } catch (err) {
      if (err instanceof SessionExpiredError) setSessionExpired(true);
      else setError((err as Error).message);
    }
  };

  const handleDeletion = async () => {
    setError(null);
    try {
      const res = await portalFetch<{
        retentionNotice?: string;
        hmsClinicalRecordsRetainedUnderLaw?: boolean;
      }>('/portal/dpdp/delete', { method: 'POST', body: JSON.stringify({}) });
      setDeletionResult(res);
      setStatusMsg(
        res.retentionNotice ||
          'Website portal data deleted. HMS clinical records remain retained under law.',
      );
      setSessionExpired(true);
    } catch (err) {
      if (err instanceof SessionExpiredError) setSessionExpired(true);
      else setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">{dict.portal.privacyCenterTitle}</h1>
        <p className="mt-1 text-sm text-slate-600">{dict.portal.privacyCenterSubtitle}</p>
      </div>

      {sessionExpired && (
        <Card className="space-y-3 border-amber-200 bg-amber-50">
          <p className="text-sm text-amber-950">{dict.portal.sessionExpiredBanner}</p>
          <Link
            href={`/${locale}/portal/login`}
            className="inline-block rounded bg-sky-800 px-3 py-1.5 text-sm font-semibold text-white"
          >
            {dict.portal.otpLoginTitle}
          </Link>
        </Card>
      )}

      {error && (
        <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          {error}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          {statusMsg}
        </div>
      )}
      {deletionResult?.hmsClinicalRecordsRetainedUnderLaw && (
        <Card className="border-amber-200 bg-amber-50/40 text-xs text-slate-800" data-testid="dpdp-retention-notice">
          {deletionResult.retentionNotice}
        </Card>
      )}

      {!sessionExpired && (
        <>
          <Card className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900">DPDP Actions</h2>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void handleExport()} data-testid="dpdp-export-btn">
                {dict.portal.exportData}
              </Button>
              <Button
                variant="outline"
                onClick={() => void handleWithdraw('PORTAL_ACCESS')}
                data-testid="dpdp-withdraw-btn"
              >
                {dict.portal.withdrawConsent} (PORTAL_ACCESS)
              </Button>
              <Button
                variant="outline"
                onClick={() => void handleDeletion()}
                data-testid="dpdp-delete-btn"
              >
                {dict.portal.requestDeletion}
              </Button>
            </div>
          </Card>

          {exportBundle && (
            <Card className="space-y-2" data-testid="dpdp-export-output">
              <h2 className="text-base font-bold text-slate-900">Exported Personal Data</h2>
              <pre className="max-h-64 overflow-auto rounded bg-slate-900 p-3 text-xs text-slate-100">
                {JSON.stringify(exportBundle, null, 2)}
              </pre>
            </Card>
          )}

          <Card className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">Consent & Privacy Requests</h2>
            {consents.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded border p-2.5 text-xs">
                <span>
                  {c.purpose} (v{c.policyVersion})
                </span>
                <Badge>{c.granted ? 'GRANTED' : 'WITHDRAWN'}</Badge>
              </div>
            ))}
            {requests.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded border p-2.5 text-xs">
                <span>{r.requestType}</span>
                <Badge>{r.status}</Badge>
              </div>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}
