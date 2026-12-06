'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { SupportedLocale, getDictionary } from '@hospital-website/shared';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { SessionExpiredError, portalFetch } from '@/lib/portal-client';

interface FamilyProfile {
  id: string;
  hmsPatientId: string;
  hmsUhid: string;
  abhaId: string | null;
  displayName: string;
  relationship: string;
  isPrimary: boolean;
}

interface SessionItem {
  id: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  isCurrent: boolean;
}

type PortalTab = 'appointments' | 'visits' | 'prescriptions' | 'reports' | 'invoices' | 'sessions';

export function PortalDashboardClient({ locale }: { locale: SupportedLocale }) {
  const dict = getDictionary(locale);
  const [user, setUser] = useState<{ id: string; mobileMasked: string } | null>(null);
  const [profiles, setProfiles] = useState<FamilyProfile[]>([]);
  const [activePatientId, setActivePatientId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<PortalTab>('appointments');

  const [appointments, setAppointments] = useState<Array<Record<string, any>>>([]);
  const [visits, setVisits] = useState<Array<Record<string, any>>>([]);
  const [prescriptions, setPrescriptions] = useState<Array<Record<string, any>>>([]);
  const [labResults, setLabResults] = useState<Array<Record<string, any>>>([]);
  const [radiologyReports, setRadiologyReports] = useState<Array<Record<string, any>>>([]);
  const [invoices, setInvoices] = useState<Array<Record<string, any>>>([]);
  const [transactions, setTransactions] = useState<Array<Record<string, any>>>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [partialAmountsInr, setPartialAmountsInr] = useState<Record<string, string>>({});
  const [activeOrder, setActiveOrder] = useState<{
    transactionId: string;
    razorpayOrderId: string;
    razorpayKeyId: string;
    amountPaise: number;
    invoiceId: string;
    status: string;
  } | null>(null);
  const [paymentPhase, setPaymentPhase] = useState<'idle' | 'verifying' | 'success' | 'failed'>('idle');

  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [signedPdfResult, setSignedPdfResult] = useState<{ signedUrl: string; expiresInSeconds: number } | null>(null);
  const [teleconsultInfo, setTeleconsultInfo] = useState<{ roomUrl: string; meetingToken: string; expiresAt: string } | null>(null);

  const [linkUhid, setLinkUhid] = useState('');
  const [linkMobile, setLinkMobile] = useState('');
  const [linkRel, setLinkRel] = useState('SPOUSE');

  const loadPatientData = useCallback(async (patientId: string) => {
    if (!patientId) return;
    setError(null);
    try {
      const [apts, vList, rxList, labList, radList, invList, txList] = await Promise.all([
        portalFetch<Array<Record<string, any>>>(`/portal/patients/${encodeURIComponent(patientId)}/appointments`),
        portalFetch<Array<Record<string, any>>>(`/portal/patients/${encodeURIComponent(patientId)}/visits`),
        portalFetch<Array<Record<string, any>>>(`/portal/patients/${encodeURIComponent(patientId)}/prescriptions`),
        portalFetch<Array<Record<string, any>>>(`/portal/patients/${encodeURIComponent(patientId)}/lab-results`),
        portalFetch<Array<Record<string, any>>>(`/portal/patients/${encodeURIComponent(patientId)}/radiology-reports`),
        portalFetch<Array<Record<string, any>>>(`/portal/patients/${encodeURIComponent(patientId)}/invoices`),
        portalFetch<Array<Record<string, any>>>(`/payments/patients/${encodeURIComponent(patientId)}/transactions`),
      ]);
      setAppointments(apts);
      setVisits(vList);
      setPrescriptions(rxList);
      setLabResults(labList);
      setRadiologyReports(radList);
      setInvoices(invList);
      setTransactions(txList);
    } catch (err) {
      if (err instanceof SessionExpiredError) {
        setSessionExpired(true);
      } else {
        setError((err as Error).message || 'Unable to load patient records');
      }
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const [me, fam, sess] = await Promise.all([
        portalFetch<{ id: string; mobileMasked: string }>('/auth/me'),
        portalFetch<FamilyProfile[]>('/portal/family'),
        portalFetch<SessionItem[]>('/auth/sessions'),
      ]);
      setUser(me);
      setProfiles(fam);
      setSessions(sess);
      const firstId = fam[0]?.hmsPatientId || '';
      setActivePatientId(firstId);
      if (firstId) {
        await loadPatientData(firstId);
      }
    } catch (err) {
      if (err instanceof SessionExpiredError) {
        setSessionExpired(true);
      } else {
        setError((err as Error).message);
      }
    } finally {
      setLoading(false);
    }
  }, [loadPatientData]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const handleProfileChange = async (patientId: string) => {
    setActivePatientId(patientId);
    setSignedPdfResult(null);
    setTeleconsultInfo(null);
    await loadPatientData(patientId);
  };

  const handleLinkFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    try {
      const added = await portalFetch<FamilyProfile>('/portal/family/link', {
        method: 'POST',
        body: JSON.stringify({
          uhid: linkUhid,
          mobile: linkMobile,
          relationship: linkRel,
        }),
      });
      const updated = await portalFetch<FamilyProfile[]>('/portal/family');
      setProfiles(updated);
      setActivePatientId(added.hmsPatientId);
      await loadPatientData(added.hmsPatientId);
      setLinkUhid('');
      setLinkMobile('');
      setStatusMessage(`Linked ${added.displayName} (${added.hmsUhid})`);
    } catch (err) {
      if (err instanceof SessionExpiredError) {
        setSessionExpired(true);
      } else {
        setError((err as Error).message);
      }
    }
  };

  const handleGeneratePdf = async (type: 'lab' | 'prescription' | 'radiology', recordId: string) => {
    if (!activePatientId) return;
    setError(null);
    try {
      const res = await portalFetch<{ signedUrl: string; expiresInSeconds: number }>(
        `/portal/patients/${encodeURIComponent(activePatientId)}/reports/pdf`,
        {
          method: 'POST',
          body: JSON.stringify({ type, recordId }),
        },
      );
      setSignedPdfResult(res);
    } catch (err) {
      if (err instanceof SessionExpiredError) setSessionExpired(true);
      else setError((err as Error).message);
    }
  };

  const handleJoinTeleconsult = async (appointmentId: string) => {
    if (!activePatientId) return;
    setError(null);
    try {
      const res = await portalFetch<{ roomUrl: string; meetingToken: string; expiresAt: string }>(
        `/portal/patients/${encodeURIComponent(activePatientId)}/teleconsult/join`,
        {
          method: 'POST',
          body: JSON.stringify({ appointmentId }),
        },
      );
      setTeleconsultInfo(res);
    } catch (err) {
      if (err instanceof SessionExpiredError) setSessionExpired(true);
      else setError((err as Error).message);
    }
  };

  const handleLogout = async (everywhere: boolean) => {
    try {
      await portalFetch(everywhere ? '/auth/logout-all' : '/auth/logout', { method: 'POST' });
    } catch {
      // Ignore error on logout cleanup
    }
    setUser(null);
    setSessionExpired(true);
  };

  if (loading) {
    return (
      <Card>
        <p role="status" className="text-sm text-slate-700">
          {dict.portal.loading}
        </p>
      </Card>
    );
  }

  if (sessionExpired || !user) {
    return (
      <Card className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">{dict.portal.otpLoginTitle}</h1>
        <p role="alert" className="text-sm text-amber-900">
          {dict.portal.sessionExpiredBanner}
        </p>
        <div className="flex gap-3">
          <Link
            href={`/${locale}/portal/login?expired=1`}
            className="rounded-md bg-sky-800 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-900"
          >
            {dict.portal.verifyOtp}
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">{dict.common.patientPortal}</h1>
          <p className="text-sm text-slate-600">{user.mobileMasked}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/${locale}/privacy-center`}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
          >
            {dict.portal.privacyCenterTitle}
          </Link>
          <Button variant="outline" onClick={() => void handleLogout(false)} data-testid="portal-logout-btn">
            {dict.portal.logout}
          </Button>
          <Button variant="outline" onClick={() => void handleLogout(true)} data-testid="portal-logout-all-btn">
            {dict.portal.logoutAll}
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          {error}
        </div>
      )}
      {statusMessage && (
        <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          {statusMessage}
        </div>
      )}

      {signedPdfResult && (
        <Card className="border-sky-200 bg-sky-50/50 space-y-2" data-testid="signed-pdf-banner">
          <p className="text-sm font-semibold text-slate-900">
            Single-use signed PDF ready (expires in {signedPdfResult.expiresInSeconds}s)
          </p>
          <a
            href={signedPdfResult.signedUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="signed-pdf-link"
            className="inline-block rounded bg-sky-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-900"
          >
            {dict.portal.downloadPdf}
          </a>
        </Card>
      )}

      {teleconsultInfo && (
        <Card className="border-emerald-200 bg-emerald-50/50 space-y-1" data-testid="teleconsult-room-card">
          <p className="text-sm font-semibold text-slate-900">Teleconsultation Room Ready</p>
          <p className="text-xs text-slate-700">Room: {teleconsultInfo.roomUrl}</p>
          <p className="text-xs text-slate-700">Expires: {teleconsultInfo.expiresAt}</p>
        </Card>
      )}

      {/* Family Switcher */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-[260px]">
            <label htmlFor="family-switcher" className="mb-1 block text-sm font-medium text-slate-900">
              {dict.portal.switchProfile}
            </label>
            <select
              id="family-switcher"
              value={activePatientId}
              onChange={(e) => void handleProfileChange(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.hmsPatientId}>
                  {p.displayName} ({p.hmsUhid} · {p.relationship})
                </option>
              ))}
            </select>
          </div>
        </div>

        <form onSubmit={(e) => void handleLinkFamily(e)} className="grid gap-3 border-t pt-4 md:grid-cols-4">
          <div>
            <label htmlFor="link-uhid" className="mb-1 block text-xs font-medium text-slate-900">
              {dict.portal.uhidLabel}
            </label>
            <Input
              id="link-uhid"
              value={linkUhid}
              onChange={(e) => setLinkUhid(e.target.value)}
              placeholder="UHID-2026-000002"
            />
          </div>
          <div>
            <label htmlFor="link-mobile" className="mb-1 block text-xs font-medium text-slate-900">
              {dict.portal.mobileOnRecordLabel}
            </label>
            <Input
              id="link-mobile"
              value={linkMobile}
              onChange={(e) => setLinkMobile(e.target.value)}
              placeholder="+919819901001"
            />
          </div>
          <div>
            <label htmlFor="link-rel" className="mb-1 block text-xs font-medium text-slate-900">
              {dict.portal.relationshipLabel}
            </label>
            <select
              id="link-rel"
              value={linkRel}
              onChange={(e) => setLinkRel(e.target.value)}
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900"
            >
              <option value="SELF">SELF</option>
              <option value="SPOUSE">SPOUSE</option>
              <option value="CHILD">CHILD</option>
              <option value="PARENT">PARENT</option>
              <option value="OTHER">OTHER</option>
            </select>
          </div>
          <div className="flex items-end">
            <Button type="submit" data-testid="link-family-btn">
              {dict.portal.linkFamilyButton}
            </Button>
          </div>
        </form>
      </Card>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={dict.common.patientPortal}>
        {(
          [
            ['appointments', dict.portal.appointments],
            ['visits', dict.portal.visits],
            ['prescriptions', dict.portal.prescriptions],
            ['reports', dict.portal.reports],
            ['invoices', dict.portal.invoices],
            ['sessions', dict.portal.sessionsTitle],
          ] as Array<[PortalTab, string]>
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            role="tab"
            aria-selected={activeTab === tabKey}
            data-testid={`portal-tab-${tabKey}`}
            onClick={() => setActiveTab(tabKey)}
            className={`rounded-md px-3.5 py-2 text-sm font-semibold ${
              activeTab === tabKey
                ? 'bg-sky-800 text-white'
                : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Panels */}
      {activeTab === 'appointments' && (
        <Card className="space-y-3">
          {appointments.length === 0 ? (
            <p className="text-sm text-slate-600">{dict.portal.emptyState}</p>
          ) : (
            appointments.map((apt) => (
              <div key={apt.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-sm">
                <div>
                  <p className="font-semibold text-slate-900">{apt.appointmentNumber}</p>
                  <p className="text-slate-600">
                    {String(apt.appointmentDate).slice(0, 10)} · {apt.startTime}–{apt.endTime} IST
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge>{apt.status}</Badge>
                  {apt.status !== 'CANCELLED' && (
                    <Button
                      variant="outline"
                      onClick={() => void handleJoinTeleconsult(apt.id)}
                      data-testid={`join-teleconsult-${apt.id}`}
                    >
                      {dict.portal.teleconsultation}
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </Card>
      )}

      {activeTab === 'visits' && (
        <Card className="space-y-3">
          {visits.length === 0 ? (
            <p className="text-sm text-slate-600">{dict.portal.emptyState}</p>
          ) : (
            visits.map((v) => (
              <div key={v.id} className="rounded border p-3 text-sm space-y-1">
                <p className="font-semibold text-slate-900">
                  {v.encounterNumber} · {v.doctorName} ({v.departmentName})
                </p>
                <p className="text-slate-700">{v.assessment || v.chiefComplaint || v.status}</p>
              </div>
            ))
          )}
        </Card>
      )}

      {activeTab === 'prescriptions' && (
        <Card className="space-y-3">
          {prescriptions.length === 0 ? (
            <p className="text-sm text-slate-600">{dict.portal.emptyState}</p>
          ) : (
            prescriptions.map((rx) => (
              <div key={rx.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-sm">
                <div>
                  <p className="font-semibold text-slate-900">{rx.prescriptionNumber} · {rx.doctorName}</p>
                  <p className="text-slate-600">{rx.items?.length ?? 0} medication(s)</p>
                </div>
                <Button
                  variant="outline"
                  onClick={() => void handleGeneratePdf('prescription', rx.id)}
                  data-testid={`pdf-rx-${rx.id}`}
                >
                  {dict.portal.downloadPdf}
                </Button>
              </div>
            ))
          )}
        </Card>
      )}

      {activeTab === 'reports' && (
        <Card className="space-y-4">
          <div className="space-y-2">
            <h2 className="text-base font-bold text-slate-900">{dict.portal.reports}</h2>
            {labResults.length === 0 && radiologyReports.length === 0 ? (
              <p className="text-sm text-slate-600">{dict.portal.emptyState}</p>
            ) : (
              <>
                {labResults.map((lab) => (
                  <div key={lab.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-sm">
                    <div>
                      <p className="font-semibold text-slate-900">{lab.orderNumber}</p>
                      <p className="text-slate-600">{lab.tests?.map((t: any) => t.testName).join(', ')}</p>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => void handleGeneratePdf('lab', lab.id)}
                      data-testid={`pdf-lab-${lab.id}`}
                    >
                      {dict.portal.downloadPdf}
                    </Button>
                  </div>
                ))}
                {radiologyReports.map((rad) => (
                  <div key={rad.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-sm">
                    <div>
                      <p className="font-semibold text-slate-900">{rad.orderNumber} · {rad.testName}</p>
                      <p className="text-slate-600">{rad.report?.impression || rad.status}</p>
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => void handleGeneratePdf('radiology', rad.id)}
                      data-testid={`pdf-rad-${rad.id}`}
                    >
                      {dict.portal.downloadPdf}
                    </Button>
                  </div>
                ))}
              </>
            )}
          </div>
        </Card>
      )}

      {activeTab === 'invoices' && (
        <Card className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900">{dict.portal.pendingBillsTitle}</h2>

          {paymentPhase === 'verifying' && (
            <p role="status" data-testid="payment-verifying-banner" className="rounded bg-amber-50 p-3 text-sm text-amber-950">
              {dict.portal.paymentVerifying}
            </p>
          )}
          {paymentPhase === 'success' && (
            <p role="status" data-testid="payment-success-banner" className="rounded bg-emerald-50 p-3 text-sm text-emerald-950">
              {dict.portal.paymentSuccess}
            </p>
          )}
          {paymentPhase === 'failed' && (
            <div role="alert" data-testid="payment-failed-banner" className="flex items-center justify-between rounded bg-red-50 p-3 text-sm text-red-900">
              <span>{dict.portal.paymentFailed}</span>
              <Button variant="outline" onClick={() => setPaymentPhase('idle')}>
                {dict.portal.retryPayment}
              </Button>
            </div>
          )}

          {activeOrder && (
            <div className="rounded border border-sky-200 bg-sky-50/40 p-3 text-xs space-y-1" data-testid="active-razorpay-order">
              <p className="font-semibold text-slate-900">
                Order {activeOrder.razorpayOrderId} · INR {(activeOrder.amountPaise / 100).toFixed(2)} ({activeOrder.status})
              </p>
            </div>
          )}

          {invoices.length === 0 ? (
            <p className="text-sm text-slate-600">{dict.portal.emptyState}</p>
          ) : (
            invoices.map((inv) => (
              <div key={inv.id} className="space-y-3 rounded border p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">{inv.invoiceNumber}</p>
                    <p className="text-xs text-slate-600">
                      {dict.portal.totalAmount}: ₹{Number(inv.totalAmountInr).toFixed(2)} ·{' '}
                      {dict.portal.paidAmount}: ₹{Number(inv.paidAmountInr).toFixed(2)} ·{' '}
                      {dict.portal.balanceDue}: ₹{Number(inv.balanceAmountInr).toFixed(2)}
                    </p>
                  </div>
                  <Badge>{inv.status}</Badge>
                </div>

                {Number(inv.balanceAmountInr) > 0 && (
                  <div className="flex flex-wrap items-end gap-3 border-t pt-3">
                    <Button
                      data-testid={`pay-full-${inv.id}`}
                      onClick={() => {
                        void (async () => {
                          setError(null);
                          try {
                            const order = await portalFetch<any>(
                              `/payments/patients/${encodeURIComponent(activePatientId)}/orders`,
                              {
                                method: 'POST',
                                headers: { 'Idempotency-Key': `pay-full-${inv.id}-${Date.now()}` },
                                body: JSON.stringify({ invoiceId: inv.id, paymentType: 'FULL' }),
                              },
                            );
                            setActiveOrder(order);
                            setPaymentPhase('verifying');
                            const rzpGlobal = (window as any).Razorpay;
                            if (typeof rzpGlobal === 'function' && order.razorpayKeyId !== 'rzp_test_sandbox') {
                              const rzp = new rzpGlobal({
                                key: order.razorpayKeyId,
                                amount: order.amountPaise,
                                currency: order.currency,
                                order_id: order.razorpayOrderId,
                                name: 'Apollo Memorial Central Hospital',
                                description: inv.invoiceNumber,
                                handler: async (resp: any) => {
                                  await portalFetch(
                                    `/payments/patients/${encodeURIComponent(activePatientId)}/verify`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify({
                                        razorpayOrderId: resp.razorpay_order_id,
                                        razorpayPaymentId: resp.razorpay_payment_id,
                                        razorpaySignature: resp.razorpay_signature,
                                      }),
                                    },
                                  );
                                  await loadPatientData(activePatientId);
                                },
                              });
                              rzp.open();
                            }
                          } catch (err) {
                            setError((err as Error).message);
                          }
                        })();
                      }}
                    >
                      {dict.portal.payFullButton}
                    </Button>

                    {inv.supportsPartialPayment !== false && (
                      <div className="flex items-end gap-2">
                        <div>
                          <label
                            htmlFor={`partial-${inv.id}`}
                            className="mb-1 block text-xs font-medium text-slate-900"
                          >
                            {dict.portal.partialAmountLabel}
                          </label>
                          <Input
                            id={`partial-${inv.id}`}
                            data-testid={`partial-amt-${inv.id}`}
                            type="number"
                            min="1"
                            max={String(inv.balanceAmountInr)}
                            value={partialAmountsInr[inv.id] ?? ''}
                            onChange={(e) =>
                              setPartialAmountsInr((prev) => ({
                                ...prev,
                                [inv.id]: e.target.value,
                              }))
                            }
                            placeholder="200"
                            className="w-28"
                          />
                        </div>
                        <Button
                          variant="outline"
                          data-testid={`pay-partial-${inv.id}`}
                          onClick={() => {
                            void (async () => {
                              setError(null);
                              const amtInr = Number(partialAmountsInr[inv.id] || 0);
                              try {
                                const order = await portalFetch<any>(
                                  `/payments/patients/${encodeURIComponent(activePatientId)}/orders`,
                                  {
                                    method: 'POST',
                                    headers: {
                                      'Idempotency-Key': `pay-part-${inv.id}-${Date.now()}`,
                                    },
                                    body: JSON.stringify({
                                      invoiceId: inv.id,
                                      paymentType: 'PARTIAL',
                                      partialAmountPaise: Math.round(amtInr * 100),
                                    }),
                                  },
                                );
                                setActiveOrder(order);
                                setPaymentPhase('verifying');
                              } catch (err) {
                                setError((err as Error).message);
                              }
                            })();
                          }}
                        >
                          {dict.portal.payPartialButton}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}

          {transactions.length > 0 && (
            <div className="space-y-2 border-t pt-4">
              <h3 className="text-sm font-bold text-slate-900">Recent Payment Transactions</h3>
              {transactions.map((tx) => (
                <div
                  key={tx.id}
                  data-testid={`tx-row-${tx.razorpayOrderId}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {tx.razorpayOrderId} · ₹{(Number(tx.amountPaise) / 100).toFixed(2)}
                    </p>
                    <p className="text-slate-600">
                      Status: {tx.status} · HMS Sync: {tx.hmsSyncStatus}
                      {tx.hmsReceiptNumber ? ` · Receipt: ${tx.hmsReceiptNumber}` : ''}
                      {tx.failureReason ? ` · ${tx.failureReason}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge>{tx.status}</Badge>
                    {(tx.status === 'CAPTURED' || tx.status === 'PARTIALLY_REFUNDED') && (
                      <Button
                        variant="outline"
                        data-testid={`receipt-pdf-${tx.razorpayOrderId}`}
                        onClick={() => {
                          void (async () => {
                            const res = await portalFetch<{
                              signedUrl: string;
                              expiresInSeconds: number;
                            }>(
                              `/payments/patients/${encodeURIComponent(activePatientId)}/transactions/${encodeURIComponent(tx.id)}/receipt-pdf`,
                              { method: 'POST' },
                            );
                            setSignedPdfResult(res);
                          })();
                        }}
                      >
                        {dict.portal.downloadReceipt}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'sessions' && (
        <Card className="space-y-2">
          {sessions.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-xs">
              <div>
                <p className="font-semibold text-slate-900">{s.ipAddress}</p>
                <p className="text-slate-600">{s.userAgent}</p>
              </div>
              {s.isCurrent && <Badge>Current</Badge>}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
