'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  CreateEnquiryInput,
  CreateEnquirySchema,
  PublicDepartmentDto,
  SupportedLocale,
  getDictionary,
} from '@hospital-website/shared';
import { Button, Card, Input, Textarea } from '@/components/ui/primitives';

export function EnquiryForm({
  locale,
  departments,
  apiBaseUrl = process.env.NEXT_PUBLIC_BFF_URL || 'http://localhost:4100/api/v1',
}: {
  locale: SupportedLocale;
  departments: PublicDepartmentDto[];
  apiBaseUrl?: string;
}) {
  const dict = getDictionary(locale);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateEnquiryInput>({
    resolver: zodResolver(CreateEnquirySchema),
    defaultValues: {
      type: 'GENERAL',
      name: '',
      mobile: '',
      email: '',
      departmentSlug: '',
      message: '',
      captchaToken: 'dev-captcha-pass',
    },
  });

  const onSubmit = async (values: CreateEnquiryInput) => {
    setServerError(null);
    setSubmittedRef(null);
    try {
      const res = await fetch(`${apiBaseUrl}/public/enquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const payload = (await res.json()) as { referenceNo?: string; message?: string };
      if (!res.ok) {
        setServerError(payload.message || 'Unable to submit enquiry');
        return;
      }
      setSubmittedRef(payload.referenceNo || 'SUBMITTED');
      reset({
        type: 'GENERAL',
        name: '',
        mobile: '',
        email: '',
        departmentSlug: '',
        message: '',
        captchaToken: 'dev-captcha-pass',
      });
    } catch {
      setServerError('Network error while submitting enquiry');
    }
  };

  return (
    <Card>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <input type="hidden" {...register('captchaToken')} />

        <div>
          <label htmlFor="enquiry-type" className="mb-1 block text-sm font-medium text-slate-900">
            {dict.contact.enquiryType}
          </label>
          <select
            id="enquiry-type"
            {...register('type')}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            <option value="GENERAL">General Enquiry</option>
            <option value="CALLBACK">Request Callback</option>
            <option value="PACKAGE">Health Check-Up Package</option>
            <option value="CORPORATE">Corporate / TPA Tie-Up</option>
            <option value="CAREER">Careers</option>
          </select>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="enquiry-name" className="mb-1 block text-sm font-medium text-slate-900">
              {dict.contact.fullName}
            </label>
            <Input
              id="enquiry-name"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'enquiry-name-error' : undefined}
              {...register('name')}
            />
            {errors.name && (
              <p id="enquiry-name-error" role="alert" className="mt-1 text-xs text-red-700">
                {errors.name.message}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="enquiry-mobile" className="mb-1 block text-sm font-medium text-slate-900">
              {dict.contact.mobile}
            </label>
            <Input
              id="enquiry-mobile"
              placeholder="+919876543210"
              aria-invalid={Boolean(errors.mobile)}
              aria-describedby={errors.mobile ? 'enquiry-mobile-error' : undefined}
              {...register('mobile')}
            />
            {errors.mobile && (
              <p id="enquiry-mobile-error" role="alert" className="mt-1 text-xs text-red-700">
                {errors.mobile.message}
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="enquiry-email" className="mb-1 block text-sm font-medium text-slate-900">
              {dict.contact.email}
            </label>
            <Input
              id="enquiry-email"
              type="email"
              aria-invalid={Boolean(errors.email)}
              {...register('email')}
            />
            {errors.email && (
              <p role="alert" className="mt-1 text-xs text-red-700">
                {errors.email.message}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="enquiry-department" className="mb-1 block text-sm font-medium text-slate-900">
              {dict.contact.department}
            </label>
            <select
              id="enquiry-department"
              {...register('departmentSlug')}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
            >
              <option value="">--</option>
              {departments.map((d) => (
                <option key={d.id} value={d.slug}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="enquiry-message" className="mb-1 block text-sm font-medium text-slate-900">
            {dict.contact.message}
          </label>
          <Textarea
            id="enquiry-message"
            rows={4}
            aria-invalid={Boolean(errors.message)}
            aria-describedby={errors.message ? 'enquiry-message-error' : undefined}
            {...register('message')}
          />
          {errors.message && (
            <p id="enquiry-message-error" role="alert" className="mt-1 text-xs text-red-700">
              {errors.message.message}
            </p>
          )}
        </div>

        <div>
          <label className="flex items-start gap-2.5 text-sm text-slate-800">
            <input
              type="checkbox"
              aria-invalid={Boolean(errors.dpdpConsent)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-sky-700 focus-visible:ring-2 focus-visible:ring-sky-600"
              {...register('dpdpConsent')}
            />
            <span>{dict.contact.dpdpConsent}</span>
          </label>
          {errors.dpdpConsent && (
            <p role="alert" className="mt-1 text-xs text-red-700">
              {errors.dpdpConsent.message}
            </p>
          )}
        </div>

        {serverError && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {serverError}
          </div>
        )}

        {submittedRef && (
          <div
            role="status"
            data-testid="enquiry-success"
            className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"
          >
            <strong>{dict.contact.successTitle}</strong> — {dict.contact.referenceLabel}:{' '}
            <code>{submittedRef}</code>
          </div>
        )}

        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? dict.contact.submitting : dict.contact.submit}
        </Button>
      </form>
    </Card>
  );
}
