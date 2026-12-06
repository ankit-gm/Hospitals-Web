'use client';

import { useEffect, useState } from 'react';
import { SupportedLocale } from '@hospital-website/shared';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { BFF_BASE_URL } from '@/lib/portal-client';

interface StaffProfile {
  id: string;
  email: string;
  fullName: string;
  role: string;
  permissions: string[];
}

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
  refundApprovals?: Array<{
    id: string;
    paymentTransactionId: string;
    amountPaise: number;
    reason: string;
    status: string;
    requestedBy?: { id: string; email: string; role: string } | null;
    approvedBy?: { id: string; email: string; role: string } | null;
  }>;
  dlqAlertCount: number;
}

function getStaffCsrfToken(): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie
    .split(';')
    .map((p) => p.trim().split('='))
    .find(([k]) => k === 'staff_csrf_token');
  return match?.[1] ? decodeURIComponent(match[1]) : '';
}

async function staffFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const method = (init.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    const csrf = getStaffCsrfToken();
    if (csrf) headers.set('x-csrf-token', csrf);
  }
  const res = await fetch(`${BFF_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });
  const body = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) {
    throw new Error(body.message || `HTTP ${res.status}`);
  }
  return body;
}

export function AdminPaymentsClient({ locale }: { locale: SupportedLocale }) {
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [enrollmentRequired, setEnrollmentRequired] = useState(false);
  const [enrollOtpUri, setEnrollOtpUri] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [issuedRecoveryCodes, setIssuedRecoveryCodes] = useState<string[] | null>(null);
  const [stepUpTotp, setStepUpTotp] = useState('');

  const [data, setData] = useState<ReconciliationData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await staffFetch<ReconciliationData>('/admin/payments/reconciliations');
      setData(json);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void (async () => {
      try {
        const me = await staffFetch<StaffProfile>('/admin/auth/me');
        setStaff(me);
        await loadData();
      } catch {
        // Not signed in as staff yet
      }
    })();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    try {
      const res = await staffFetch<{
        requires2fa: boolean;
        enrollmentRequired: boolean;
        challengeToken: string;
      }>('/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setChallengeToken(res.challengeToken);
      setEnrollmentRequired(res.enrollmentRequired);
      if (res.enrollmentRequired) {
        const enroll = await staffFetch<{ secretBase32: string; otpauthUri: string }>(
          '/admin/auth/2fa/enroll/begin',
          {
            method: 'POST',
            body: JSON.stringify({ challengeToken: res.challengeToken }),
          },
        );
        setEnrollOtpUri(enroll.otpauthUri);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setError(null);
    try {
      const endpoint = enrollmentRequired
        ? '/admin/auth/2fa/enroll/confirm'
        : '/admin/auth/2fa/verify';
      const payload = enrollmentRequired
        ? { challengeToken, totpCode }
        : {
            challengeToken,
            ...(recoveryCode.trim() ? { recoveryCode: recoveryCode.trim() } : { totpCode }),
          };
      const res = await staffFetch<{ staff: StaffProfile; recoveryCodes?: string[] }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStaff(res.staff);
      if (res.recoveryCodes) {
        setIssuedRecoveryCodes(res.recoveryCodes);
      }
      setChallengeToken(null);
      setTotpCode('');
      setRecoveryCode('');
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRunReconcile = async () => {
    setError(null);
    setStatusMsg(null);
    try {
      const json = await staffFetch<{ checked: number; discrepanciesFound: number }>(
        '/admin/payments/reconcile/run',
        { method: 'POST' },
      );
      setStatusMsg(
        `Reconciled ${json.checked} transactions (${json.discrepanciesFound} mismatches found).`,
      );
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRetrySync = async (txId: string) => {
    setError(null);
    setStatusMsg(null);
    try {
      await staffFetch(`/admin/payments/${encodeURIComponent(txId)}/retry-sync`, {
        method: 'POST',
      });
      setStatusMsg(`HMS write-back succeeded for transaction ${txId}`);
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDecideApproval = async (approvalId: string, approve: boolean) => {
    setError(null);
    setStatusMsg(null);
    try {
      await staffFetch(`/admin/payments/refund-requests/${encodeURIComponent(approvalId)}/decide`, {
        method: 'POST',
        body: JSON.stringify({
          approve,
          totpCode: stepUpTotp,
          ...(approve ? {} : { rejectedReason: 'Rejected in staff portal' }),
        }),
      });
      setStatusMsg(approve ? 'Refund approved and executed' : 'Refund request rejected');
      setStepUpTotp('');
      await loadData();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleLogout = async () => {
    await staffFetch('/admin/auth/logout', { method: 'POST' }).catch(() => undefined);
    setStaff(null);
    setData(null);
    setChallengeToken(null);
  };

  return (
    <div className="space-y-6" data-locale={locale}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Payment Reconciliation & DLQ Review</h1>
          <p className="mt-1 text-sm text-slate-600">
            Role-restricted staff operations with mandatory 2FA, maker-checker refunds, and audit trail.
          </p>
        </div>
        {staff && (
          <div className="flex items-center gap-3">
            <Badge data-testid="staff-role-badge">
              {staff.email} · {staff.role}
            </Badge>
            <Button variant="outline" onClick={() => void handleLogout()} data-testid="staff-logout-btn">
              Sign Out
            </Button>
          </div>
        )}
      </div>

      {!staff && (
        <Card className="max-w-lg space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Staff Sign In (2FA Required)</h2>
          {!challengeToken ? (
            <form onSubmit={(e) => void handleLogin(e)} className="space-y-3">
              <div>
                <label htmlFor="staff-email" className="mb-1 block text-sm font-medium text-slate-900">
                  Staff Email
                </label>
                <Input
                  id="staff-email"
                  data-testid="staff-email-input"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="finance@hospital.local"
                />
              </div>
              <div>
                <label htmlFor="staff-password" className="mb-1 block text-sm font-medium text-slate-900">
                  Password
                </label>
                <Input
                  id="staff-password"
                  data-testid="staff-password-input"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <Button type="submit" data-testid="staff-login-btn">
                Continue to 2FA
              </Button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleVerify2fa(e)} className="space-y-3">
              {enrollOtpUri && (
                <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 break-all">
                  Enroll authenticator URI: {enrollOtpUri}
                </div>
              )}
              <div>
                <label htmlFor="staff-totp" className="mb-1 block text-sm font-medium text-slate-900">
                  Authenticator 6-digit TOTP Code
                </label>
                <Input
                  id="staff-totp"
                  data-testid="staff-totp-input"
                  inputMode="numeric"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                />
              </div>
              {!enrollmentRequired && (
                <div>
                  <label htmlFor="staff-recovery" className="mb-1 block text-sm font-medium text-slate-900">
                    Or Single-Use Recovery Code
                  </label>
                  <Input
                    id="staff-recovery"
                    data-testid="staff-recovery-input"
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    placeholder="XXXXX-XXXXX"
                  />
                </div>
              )}
              <Button type="submit" data-testid="staff-verify-2fa-btn">
                Verify 2FA & Open Console
              </Button>
            </form>
          )}
        </Card>
      )}

      {issuedRecoveryCodes && (
        <Card className="border-amber-200 bg-amber-50 text-xs text-amber-950">
          <p className="font-semibold">Save these single-use recovery codes (shown once):</p>
          <p className="mt-1 font-mono">{issuedRecoveryCodes.join(', ')}</p>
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

      {staff && (
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void loadData()} disabled={loading} data-testid="load-reconciliations-btn">
            Refresh Queue
          </Button>
          <Button variant="outline" onClick={() => void handleRunReconcile()} data-testid="run-reconcile-btn">
            Run Reconciliation
          </Button>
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

          <Card className="space-y-3" data-testid="refund-approvals-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">Maker-Checker Refund Approvals</h2>
              <div className="flex items-center gap-2">
                <label htmlFor="stepup-totp" className="text-xs font-medium text-slate-900">
                  Fresh 2FA Code:
                </label>
                <Input
                  id="stepup-totp"
                  className="w-28"
                  value={stepUpTotp}
                  onChange={(e) => setStepUpTotp(e.target.value)}
                  placeholder="TOTP"
                />
              </div>
            </div>
            {!data.refundApprovals || data.refundApprovals.length === 0 ? (
              <p className="text-sm text-slate-600">No pending or recent high-value refund approvals.</p>
            ) : (
              data.refundApprovals.map((app) => (
                <div key={app.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">
                      INR {(app.amountPaise / 100).toFixed(2)} · {app.reason}
                    </p>
                    <p className="text-slate-600">
                      Requested by: {app.requestedBy?.email || 'staff'} · Status: {app.status}
                    </p>
                  </div>
                  {app.status === 'PENDING_APPROVAL' && (
                    <div className="flex gap-2">
                      <Button onClick={() => void handleDecideApproval(app.id, true)}>Approve</Button>
                      <Button variant="outline" onClick={() => void handleDecideApproval(app.id, false)}>
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              ))
            )}
          </Card>
        </>
      )}
    </div>
  );
}
