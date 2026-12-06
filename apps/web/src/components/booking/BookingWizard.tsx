'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  PublicDepartmentDto,
  PublicDoctorDto,
  SupportedLocale,
  formatInrFromPaise,
  getDictionary,
} from '@hospital-website/shared';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

interface SlotItem {
  startTime: string;
  endTime: string;
  branchId?: string;
  available: boolean;
  locked?: boolean;
}

interface BookingResult {
  bookingId: string;
  appointmentNumber: string | null;
  doctorId: string;
  departmentId: string;
  branchId: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  status: string;
  manageToken?: string;
}

function getNextDays(count = 7): string[] {
  const days: string[] = [];
  const base = new Date();
  for (let i = 1; i <= count; i += 1) {
    const d = new Date(base.getTime() + i * 86_400_000);
    // Skip Sunday for smoother default UX; user can still pick any date via date input
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

export function BookingWizard({
  locale,
  departments,
  doctors,
  initialDepartmentSlug = '',
  initialDoctorSlug = '',
  apiBaseUrl = process.env.NEXT_PUBLIC_BFF_URL || 'http://localhost:4100/api/v1',
}: {
  locale: SupportedLocale;
  departments: PublicDepartmentDto[];
  doctors: PublicDoctorDto[];
  initialDepartmentSlug?: string;
  initialDoctorSlug?: string;
  apiBaseUrl?: string;
}) {
  const dict = getDictionary(locale);
  const initialDoc = doctors.find((d) => d.slug === initialDoctorSlug);
  const [selectedDeptSlug, setSelectedDeptSlug] = useState(
    initialDoc?.departmentSlug || initialDepartmentSlug || departments[0]?.slug || '',
  );
  const [selectedDoctorSlug, setSelectedDoctorSlug] = useState(
    initialDoc?.slug || '',
  );
  const [selectedDate, setSelectedDate] = useState(() => getNextDays(2)[0] ?? '');

  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [resolvedDoctorId, setResolvedDoctorId] = useState('');
  const [resolvedDeptId, setResolvedDeptId] = useState('');
  const [resolvedBranchId, setResolvedBranchId] = useState('default-branch');
  const [onLeave, setOnLeave] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotError, setSlotError] = useState<string | null>(null);

  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [lockToken, setLockToken] = useState<string | null>(null);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [lockExpiresAt, setLockExpiresAt] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [slotExpired, setSlotExpired] = useState(false);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [mobile, setMobile] = useState('');
  const [uhid, setUhid] = useState('');
  const [reason, setReason] = useState('');
  const [dpdpConsent, setDpdpConsent] = useState(false);

  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [bookingOtpToken, setBookingOtpToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [confirmed, setConfirmed] = useState<BookingResult | null>(null);
  const [manageMode, setManageMode] = useState<'none' | 'reschedule' | 'cancel'>('none');
  const [manageReason, setManageReason] = useState('');
  const [manageMessage, setManageMessage] = useState<string | null>(null);

  const doctorsInDept = useMemo(() => {
    if (!selectedDeptSlug) return doctors;
    return doctors.filter((d) => d.departmentSlug === selectedDeptSlug);
  }, [doctors, selectedDeptSlug]);

  const activeDoctor = useMemo(
    () => doctors.find((d) => d.slug === selectedDoctorSlug) ?? doctorsInDept[0] ?? null,
    [doctors, doctorsInDept, selectedDoctorSlug],
  );

  useEffect(() => {
    if (!selectedDoctorSlug && doctorsInDept[0]) {
      setSelectedDoctorSlug(doctorsInDept[0].slug);
    }
  }, [doctorsInDept, selectedDoctorSlug]);

  const loadSlots = async (docSlug: string, dateStr: string) => {
    if (!docSlug || !dateStr) return;
    setLoadingSlots(true);
    setSlotError(null);
    setOnLeave(false);
    try {
      const res = await fetch(
        `${apiBaseUrl}/bookings/slots?doctorId=${encodeURIComponent(docSlug)}&date=${encodeURIComponent(dateStr)}`,
      );
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string };
        setSlotError(errBody.message || 'Unable to load slots');
        setSlots([]);
        return;
      }
      const data = (await res.json()) as {
        doctorId: string;
        departmentId: string;
        branchId: string;
        onLeave: boolean;
        slots: SlotItem[];
      };
      setResolvedDoctorId(data.doctorId);
      setResolvedDeptId(data.departmentId);
      setResolvedBranchId(data.branchId || 'default-branch');
      setOnLeave(Boolean(data.onLeave));
      setSlots(data.slots ?? []);
    } catch {
      setSlotError('Network error while fetching real-time slots');
      setSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  };

  useEffect(() => {
    if (activeDoctor && selectedDate) {
      void loadSlots(activeDoctor.slug, selectedDate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoctor?.slug, selectedDate]);

  useEffect(() => {
    if (!lockExpiresAt) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.floor((lockExpiresAt - Date.now()) / 1000));
      setSecondsLeft(diff);
      if (diff === 0 && lockToken) {
        setSlotExpired(true);
        setLockToken(null);
        setOwnerToken(null);
        setSelectedSlot(null);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lockExpiresAt, lockToken]);

  const handleSelectSlot = async (slot: SlotItem) => {
    if (!slot.available || !activeDoctor) return;
    setActionError(null);
    setSlotExpired(false);

    if (lockToken && ownerToken) {
      await fetch(`${apiBaseUrl}/bookings/locks/${encodeURIComponent(lockToken)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ownerToken }),
      }).catch(() => undefined);
    }

    try {
      const res = await fetch(`${apiBaseUrl}/bookings/locks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doctorId: resolvedDoctorId || activeDoctor.hmsDoctorId,
          branchId: slot.branchId || resolvedBranchId || 'default-branch',
          date: selectedDate,
          startTime: slot.startTime,
          endTime: slot.endTime,
        }),
      });
      const payload = (await res.json()) as {
        lockToken?: string;
        ownerToken?: string;
        doctorId?: string;
        departmentId?: string;
        branchId?: string;
        expiresAt?: string;
        message?: string;
      };
      if (!res.ok || !payload.lockToken || !payload.ownerToken) {
        setActionError(payload.message || 'Could not hold selected slot');
        await loadSlots(activeDoctor.slug, selectedDate);
        return;
      }

      setSelectedSlot(slot);
      setLockToken(payload.lockToken);
      setOwnerToken(payload.ownerToken);
      if (payload.doctorId) setResolvedDoctorId(payload.doctorId);
      if (payload.departmentId) setResolvedDeptId(payload.departmentId);
      if (payload.branchId) setResolvedBranchId(payload.branchId);
      setLockExpiresAt(payload.expiresAt ? new Date(payload.expiresAt).getTime() : Date.now() + 300_000);
    } catch {
      setActionError('Network error while locking slot');
    }
  };

  const handleRequestOtp = async () => {
    setActionError(null);
    if (!mobile.trim()) {
      setActionError(dict.booking.mobile);
      return;
    }
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile, captchaToken: 'dev-captcha-pass' }),
      });
      const payload = (await res.json()) as { sent?: boolean; message?: string };
      if (!res.ok) {
        setActionError(payload.message || 'Unable to send OTP');
        return;
      }
      setOtpSent(true);
    } catch {
      setActionError('Network error while sending OTP');
    }
  };

  const handleVerifyOtp = async () => {
    setActionError(null);
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile, otp: otpCode }),
      });
      const payload = (await res.json()) as { bookingOtpToken?: string; message?: string };
      if (!res.ok || !payload.bookingOtpToken) {
        setActionError(payload.message || 'Invalid OTP');
        return;
      }
      setBookingOtpToken(payload.bookingOtpToken);
    } catch {
      setActionError('Network error while verifying OTP');
    }
  };

  const handleConfirmBooking = async () => {
    setActionError(null);
    if (!lockToken || !ownerToken || !selectedSlot) {
      setSlotExpired(true);
      return;
    }
    if (!bookingOtpToken) {
      setActionError('Please verify your mobile OTP before confirming.');
      return;
    }
    if (!dpdpConsent) {
      setActionError('DPDP consent is required.');
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `book-${Date.now()}`;

      const res = await fetch(`${apiBaseUrl}/bookings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          lockToken,
          ownerToken,
          bookingOtpToken,
          departmentId: resolvedDeptId,
          doctorId: resolvedDoctorId,
          branchId: resolvedBranchId,
          appointmentDate: selectedDate,
          startTime: selectedSlot.startTime,
          endTime: selectedSlot.endTime,
          uhid: uhid.trim() || undefined,
          mobile,
          firstName,
          lastName,
          reason,
          payAtBooking: false,
          dpdpConsent: true,
        }),
      });

      const payload = (await res.json()) as BookingResult & { message?: string };
      if (!res.ok) {
        if (res.status === 409 && payload.message?.toLowerCase().includes('expired')) {
          setSlotExpired(true);
        }
        setActionError(payload.message || 'Booking confirmation failed');
        return;
      }

      setConfirmed(payload);
      if (payload.manageToken) {
        setBookingOtpToken(payload.manageToken);
      }
      setLockExpiresAt(null);
    } catch {
      setActionError('Network error while confirming booking');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReschedule = async () => {
    if (!confirmed || !lockToken || !ownerToken || !selectedSlot || !bookingOtpToken) {
      setActionError('Select and lock a new slot before rescheduling.');
      return;
    }
    setActionError(null);
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/${encodeURIComponent(confirmed.bookingId)}/reschedule`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `resched-${Date.now()}`,
        },
        body: JSON.stringify({
          lockToken,
          ownerToken,
          bookingOtpToken,
          appointmentDate: selectedDate,
          startTime: selectedSlot.startTime,
          endTime: selectedSlot.endTime,
          reason: manageReason || 'Patient requested time change',
        }),
      });
      const payload = (await res.json()) as BookingResult & { message?: string };
      if (!res.ok) {
        setActionError(payload.message || 'Unable to reschedule booking');
        return;
      }
      setConfirmed(payload);
      if (payload.manageToken) {
        setBookingOtpToken(payload.manageToken);
      }
      setManageMode('none');
      setManageMessage(dict.booking.rescheduledBanner);
      setLockExpiresAt(null);
    } catch {
      setActionError('Network error while rescheduling');
    }
  };

  const handleCancel = async () => {
    if (!confirmed || !bookingOtpToken) return;
    setActionError(null);
    try {
      const res = await fetch(`${apiBaseUrl}/bookings/${encodeURIComponent(confirmed.bookingId)}/cancel`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingOtpToken,
          reason: manageReason || 'Patient cancelled online',
        }),
      });
      const payload = (await res.json()) as BookingResult & { message?: string };
      if (!res.ok) {
        setActionError(payload.message || 'Unable to cancel booking');
        return;
      }
      setConfirmed(payload);
      if (payload.manageToken) {
        setBookingOtpToken(payload.manageToken);
      }
      setManageMode('none');
      setManageMessage(dict.booking.cancelledBanner);
    } catch {
      setActionError('Network error while cancelling');
    }
  };

  const stepLabels = [
    dict.booking.stepDepartment,
    dict.booking.stepDoctor,
    dict.booking.stepDate,
    dict.booking.stepSlot,
    dict.booking.stepDetails,
    dict.booking.stepOtp,
    dict.booking.stepConfirm,
  ];
  const currentStepIdx = confirmed
    ? 6
    : bookingOtpToken
      ? 6
      : selectedSlot
        ? 4
        : activeDoctor
          ? 3
          : 0;

  return (
    <div className="space-y-6">
      <nav aria-label="Booking progress" className="overflow-x-auto">
        <ol className="flex min-w-max items-center gap-2 text-xs">
          {stepLabels.map((label, idx) => (
            <li
              key={label}
              aria-current={idx === currentStepIdx ? 'step' : undefined}
              className={`rounded-full px-3 py-1 font-semibold ${
                idx <= currentStepIdx
                  ? 'bg-sky-800 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {idx + 1}. {label}
            </li>
          ))}
        </ol>
      </nav>

      {slotExpired && (
        <div
          role="alert"
          data-testid="slot-expired-alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <div>
            <strong>{dict.booking.slotExpiredTitle}</strong> — {dict.booking.slotExpiredBody}
          </div>
          <Button
            variant="outline"
            onClick={() => activeDoctor && void loadSlots(activeDoctor.slug, selectedDate)}
          >
            {dict.booking.reloadSlots}
          </Button>
        </div>
      )}

      {actionError && (
        <div role="alert" aria-live="assertive" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          {actionError}
        </div>
      )}

      {confirmed && manageMode !== 'reschedule' ? (
        <Card data-testid="booking-confirmed-card" className="space-y-4 border-emerald-200 bg-emerald-50/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-2xl font-bold text-slate-900">{dict.booking.confirmedTitle}</h2>
            <Badge>{confirmed.status}</Badge>
          </div>
          {manageMessage && (
            <p role="status" className="rounded bg-white p-3 text-sm font-medium text-slate-900">
              {manageMessage}
            </p>
          )}
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-slate-900">{dict.booking.appointmentNumberLabel}</dt>
              <dd data-testid="booking-appointment-number">{confirmed.appointmentNumber || confirmed.bookingId}</dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-900">{dict.booking.stepDate}</dt>
              <dd>{confirmed.appointmentDate} · {confirmed.startTime}–{confirmed.endTime} IST</dd>
            </div>
          </dl>

          {confirmed.status !== 'CANCELLED' && (
            <div className="space-y-3 border-t pt-4">
              <div className="flex flex-wrap gap-3">
                <Button
                  variant="outline"
                  onClick={() => {
                    setManageMode('reschedule');
                    setSelectedSlot(null);
                    setLockToken(null);
                    if (activeDoctor) void loadSlots(activeDoctor.slug, selectedDate);
                  }}
                >
                  {dict.booking.rescheduleButton}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setManageMode(manageMode === 'cancel' ? 'none' : 'cancel')}
                >
                  {dict.booking.cancelButton}
                </Button>
              </div>

              {manageMode === 'cancel' && (
                <div className="space-y-3 rounded-md border bg-white p-4">
                  <label htmlFor="cancel-reason" className="block text-sm font-medium text-slate-900">
                    {dict.booking.cancelReasonLabel}
                  </label>
                  <Input
                    id="cancel-reason"
                    value={manageReason}
                    onChange={(e) => setManageReason(e.target.value)}
                    placeholder="Personal schedule conflict"
                  />
                  <Button onClick={() => void handleCancel()} data-testid="confirm-cancel-btn">
                    {dict.booking.cancelButton}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {/* Step 1–3: Department, Doctor, Date */}
            <Card className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <label htmlFor="book-department" className="mb-1 block text-sm font-medium text-slate-900">
                    {dict.booking.selectDepartment}
                  </label>
                  <select
                    id="book-department"
                    value={selectedDeptSlug}
                    onChange={(e) => {
                      setSelectedDeptSlug(e.target.value);
                      setSelectedDoctorSlug('');
                      setSelectedSlot(null);
                      setLockToken(null);
                    }}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.slug}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="book-doctor" className="mb-1 block text-sm font-medium text-slate-900">
                    {dict.booking.selectDoctor}
                  </label>
                  <select
                    id="book-doctor"
                    value={activeDoctor?.slug || ''}
                    onChange={(e) => {
                      setSelectedDoctorSlug(e.target.value);
                      setSelectedSlot(null);
                      setLockToken(null);
                    }}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
                  >
                    {doctorsInDept.map((doc) => (
                      <option key={doc.id} value={doc.slug}>
                        {doc.fullName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="book-date" className="mb-1 block text-sm font-medium text-slate-900">
                    {dict.booking.selectDate}
                  </label>
                  <Input
                    id="book-date"
                    type="date"
                    value={selectedDate}
                    onChange={(e) => {
                      setSelectedDate(e.target.value);
                      setSelectedSlot(null);
                      setLockToken(null);
                    }}
                  />
                </div>
              </div>
            </Card>

            {/* Step 4: Real-time Slots */}
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">{dict.booking.selectSlot}</h2>
                {lockToken && secondsLeft > 0 && (
                  <span role="status" className="rounded bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-900">
                    {dict.booking.slotLockCountdown}: {Math.floor(secondsLeft / 60)}:
                    {String(secondsLeft % 60).padStart(2, '0')}
                  </span>
                )}
              </div>

              {loadingSlots ? (
                <p role="status" className="text-sm text-slate-600">{dict.booking.loadingSlots}</p>
              ) : slotError ? (
                <p role="alert" className="text-sm text-red-700">{slotError}</p>
              ) : onLeave ? (
                <p role="status" className="text-sm text-amber-800">{dict.booking.doctorOnLeave}</p>
              ) : slots.length === 0 ? (
                <p role="status" className="text-sm text-slate-600">{dict.booking.noSlotsAvailable}</p>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6" role="group" aria-label={dict.booking.selectSlot}>
                  {slots.map((slot) => {
                    const isSelected = selectedSlot?.startTime === slot.startTime;
                    return (
                      <button
                        key={slot.startTime}
                        type="button"
                        disabled={!slot.available && !isSelected}
                        data-testid={`slot-${slot.startTime}`}
                        aria-pressed={isSelected}
                        onClick={() => void handleSelectSlot(slot)}
                        className={`rounded-md border px-2.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                          isSelected
                            ? 'border-sky-800 bg-sky-800 text-white'
                            : slot.available
                              ? 'border-slate-300 bg-white text-slate-900 hover:bg-sky-50'
                              : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through'
                        }`}
                      >
                        {slot.startTime}
                      </button>
                    );
                  })}
                </div>
              )}

              {manageMode === 'reschedule' && confirmed && (
                <div className="space-y-3 border-t pt-4">
                  <label htmlFor="resched-reason" className="block text-sm font-medium text-slate-900">
                    {dict.booking.cancelReasonLabel}
                  </label>
                  <Input
                    id="resched-reason"
                    value={manageReason}
                    onChange={(e) => setManageReason(e.target.value)}
                    placeholder="Need a later slot"
                  />
                  <div className="flex gap-2">
                    <Button onClick={() => void handleReschedule()} data-testid="confirm-reschedule-btn">
                      {dict.booking.rescheduleButton}
                    </Button>
                    <Button variant="outline" onClick={() => setManageMode('none')}>
                      {dict.booking.back}
                    </Button>
                  </div>
                </div>
              )}
            </Card>

            {/* Step 5 & 6: Details & OTP */}
            {manageMode === 'none' && (
              <Card className="space-y-4">
                <h2 className="text-lg font-bold text-slate-900">{dict.booking.stepDetails}</h2>
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="book-first-name" className="mb-1 block text-sm font-medium text-slate-900">
                      {dict.booking.firstName}
                    </label>
                    <Input id="book-first-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="book-last-name" className="mb-1 block text-sm font-medium text-slate-900">
                      {dict.booking.lastName}
                    </label>
                    <Input id="book-last-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="book-mobile" className="mb-1 block text-sm font-medium text-slate-900">
                      {dict.booking.mobile}
                    </label>
                    <Input
                      id="book-mobile"
                      placeholder="+919876543210"
                      value={mobile}
                      onChange={(e) => {
                        setMobile(e.target.value);
                        setBookingOtpToken(null);
                      }}
                    />
                  </div>
                  <div>
                    <label htmlFor="book-uhid" className="mb-1 block text-sm font-medium text-slate-900">
                      {dict.booking.uhid}
                    </label>
                    <Input
                      id="book-uhid"
                      placeholder="UHID-2026-000001"
                      value={uhid}
                      onChange={(e) => setUhid(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="book-reason" className="mb-1 block text-sm font-medium text-slate-900">
                    {dict.booking.reason}
                  </label>
                  <Input id="book-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
                </div>

                <label className="flex items-start gap-2 text-sm text-slate-800">
                  <input
                    id="book-consent"
                    type="checkbox"
                    checked={dpdpConsent}
                    onChange={(e) => setDpdpConsent(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-sky-700"
                  />
                  <span>{dict.booking.dpdpConsent}</span>
                </label>

                <div className="space-y-3 rounded-md border bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <Button variant="outline" onClick={() => void handleRequestOtp()} data-testid="send-otp-btn">
                      {dict.booking.sendOtp}
                    </Button>
                    {bookingOtpToken && (
                      <Badge data-testid="otp-verified-badge">{dict.booking.otpVerifiedBadge}</Badge>
                    )}
                  </div>

                  {otpSent && !bookingOtpToken && (
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="min-w-[180px]">
                        <label htmlFor="book-otp" className="mb-1 block text-xs font-medium text-slate-900">
                          {dict.booking.otpLabel}
                        </label>
                        <Input
                          id="book-otp"
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value)}
                          placeholder="123456"
                          maxLength={6}
                        />
                      </div>
                      <Button onClick={() => void handleVerifyOtp()} data-testid="verify-otp-btn">
                        {dict.booking.verifyOtp}
                      </Button>
                    </div>
                  )}
                </div>

                <Button
                  onClick={() => void handleConfirmBooking()}
                  disabled={submitting || !selectedSlot || !bookingOtpToken}
                  data-testid="confirm-booking-btn"
                >
                  {submitting ? dict.booking.confirming : dict.booking.confirmBooking}
                </Button>
              </Card>
            )}
          </div>

          {/* Summary Sidebar */}
          <Card className="h-fit space-y-3">
            <h2 className="text-lg font-bold text-slate-900">{dict.booking.stepConfirm}</h2>
            {activeDoctor && (
              <div className="space-y-1 text-sm text-slate-700">
                <p className="font-semibold text-slate-900">{activeDoctor.fullName}</p>
                <p>{activeDoctor.departmentName}</p>
                <p>
                  {dict.common.consultationFee}:{' '}
                  {formatInrFromPaise(activeDoctor.consultationFeeInr * 100)}
                </p>
              </div>
            )}
            <p className="text-sm text-slate-700">
              {dict.booking.stepDate}: <strong>{selectedDate}</strong>
            </p>
            <p className="text-sm text-slate-700">
              {dict.booking.stepSlot}:{' '}
              <strong>{selectedSlot ? `${selectedSlot.startTime}–${selectedSlot.endTime}` : '—'}</strong>
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}
