'use client';

import { useState } from 'react';
import { SupportedLocale } from '@hospital-website/shared';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { BFF_BASE_URL } from '@/lib/portal-client';

interface ReconciliationData {
  items: Array<{
    id: string;
    paymentTxId: string | null;
    hmsInvoiceId: string;
    hmsPatientId: string;
    razorpayPaymentId: string | null;
    discrepancyType: string;
    razorpayAmountPaise: number;
    hmsPaidPaise: number;
    status: string;
    detectedAt: string;
  }>;
  dlqTransactions: Array<{
    id: string;
    hmsInvoiceId: string;
    hmsInvoiceNumber: string | null;
    razorpayOrderId: string;
    razorpayPaymentId: string | null;
    amountPaise: number;
    hmsSyncStatus: string;
    lastError: string | null;
  }>;
  dlqAlertCount: number;
}

export function AdminPaymentsClient({ locale }: { locale: SupportedLocale }) {
  const [staffKey, setStaffKey] = useState('');
  const [data, setData] = useState<ReconciliationData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadData = async (keyOverride?: string) => {
    const key = keyOverride ?? staffKey;
    if (!key) {
      setError('Enter staff review key');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${BFF_BASE_URL}/admin/payments/reconciliations`, {
        headers: { 'x-staff-key': key },
      });
      const json = (await res.json()) as ReconciliationData & { message?: string };
      if (!res.ok) {
        setError(json.message || 'Unable to load reconciliations');
        return;
      }
      setData(json);
    } catch {
      setError('Network error loading payment reconciliations');
    } finally {
      setLoading(false);
    }
  };

  const handleRunReconcile = async () => {
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`${BFF_BASE_URL}/admin/payments/reconcile/run`, {
        method: 'POST',
        headers: { 'x-staff-key': staffKey },
      });
      const json = (await res.json()) as { checked?: number; discrepanciesFound?: number; message?: string };
      if (!res.ok) {
        setError(json.message || 'Reconciliation failed');
        return;
      }
      setStatusMsg(`Reconciled ${json.checked ?? 0} transactions (${json.discrepanciesFound ?? 0} mismatches found).`);
      await loadData();
    } catch {
      setError('Network error running reconciliation');
    }
  };

  const handleRetrySync = async (txId: string) => {
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`${BFF_BASE_URL}/admin/payments/${encodeURIComponent(txId)}/retry-sync`, {
        method: 'POST',
        headers: { 'x-staff-key': staffKey },
      });
      const json = (await res.json()) as { message?: string };
      if (!res.ok) {
        setError(json.message || 'Retry sync failed');
        return;
      }
      setStatusMsg(`HMS write-back succeeded for transaction ${txId}`);
      await loadData();
    } catch {
      setError('Network error retrying HMS sync');
    }
  };

  return (
    <div className="space-y-6" data-locale={locale}>
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Payment Reconciliation & DLQ Review</h1>
        <p className="mt-1 text-sm text-slate-600">
          Compare captured Razorpay payments against HMS billing ledgers and recover dead-lettered write-backs.
        </p>
      </div>

      <Card className="flex flex-wrap items-end gap-3">
        <div className="min-w-[260px] flex-1">
          <label htmlFor="staff-admin-key" className="mb-1 block text-sm font-medium text-slate-900">
            Staff Review API Key
          </label>
          <Input
            id="staff-admin-key"
            type="password"
            value={staffKey}
            onChange={(e) => setStaffKey(e.target.value)}
            placeholder="Enter staff key"
          />
        </div>
        <Button onClick={() => void loadData()} disabled={loading} data-testid="load-reconciliations-btn">
          Load Queue
        </Button>
        <Button variant="outline" onClick={() => void handleRunReconcile()} disabled={!staffKey} data-testid="run-reconcile-btn">
          Run Reconciliation
        </Button>
      </Card>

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

      {data && (
        <>
          <Card className="space-y-3" data-testid="reconciliation-items-card">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Discrepancies</h2>
              <Badge>DLQ Alerts: {data.dlqAlertCount}</Badge>
            </div>
            {data.items.length === 0 ? (
              <p className="text-sm text-slate-600">All captured Razorpay payments match HMS billing ledgers.</p>
            ) : (
              data.items.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {item.discrepancyType} · Invoice {item.hmsInvoiceId}
                    </p>
                    <p className="text-slate-600">
                      Razorpay: INR {(item.razorpayAmountPaise / 100).toFixed(2)} | HMS: INR{' '}
                      {(item.hmsPaidPaise / 100).toFixed(2)}
                    </p>
                  </div>
                  <Badge>{item.status}</Badge>
                </div>
              ))
            )}
          </Card>

          <Card className="space-y-3" data-testid="dlq-items-card">
            <h2 className="text-lg font-bold text-slate-900">HMS Write-Back Retry / DLQ Queue</h2>
            {data.dlqTransactions.length === 0 ? (
              <p className="text-sm text-slate-600">No failed or DLQ HMS write-back jobs.</p>
            ) : (
              data.dlqTransactions.map((tx) => (
                <div key={tx.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {tx.hmsInvoiceNumber || tx.hmsInvoiceId} · {tx.razorpayOrderId}
                    </p>
                    <p className="text-slate-600">
                      Status: {tx.hmsSyncStatus} · Error: {tx.lastError || 'Pending retry'}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    onClick={() => void handleRetrySync(tx.id)}
                    data-testid={`retry-sync-${tx.id}`}
                  >
                    Retry HMS Sync
                  </Button>
                </div>
              ))
            )}
          </Card>
        </>
      )}
    </div>
  );
}
