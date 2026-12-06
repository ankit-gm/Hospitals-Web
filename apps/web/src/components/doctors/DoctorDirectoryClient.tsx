'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  PublicDepartmentDto,
  PublicDoctorDto,
  SupportedLocale,
  formatInrFromPaise,
  getDictionary,
} from '@hospital-website/shared';
import { Badge, Card, Input } from '@/components/ui/primitives';

export function DoctorDirectoryClient({
  locale,
  doctors,
  departments,
  initialDepartment = '',
  initialQuery = '',
}: {
  locale: SupportedLocale;
  doctors: PublicDoctorDto[];
  departments: PublicDepartmentDto[];
  initialDepartment?: string;
  initialQuery?: string;
}) {
  const dict = getDictionary(locale);
  const [selectedDepartment, setSelectedDepartment] = useState(initialDepartment);
  const [query, setQuery] = useState(initialQuery);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return doctors.filter((doc) => {
      if (selectedDepartment && doc.departmentSlug !== selectedDepartment) {
        return false;
      }
      if (!q) return true;
      return `${doc.fullName} ${doc.specialization} ${doc.departmentName} ${doc.qualification}`
        .toLowerCase()
        .includes(q);
    });
  }, [doctors, selectedDepartment, query]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 md:grid-cols-2">
        <div>
          <label htmlFor="doctor-search" className="mb-1.5 block text-sm font-medium text-slate-800">
            {dict.common.searchPlaceholder}
          </label>
          <Input
            id="doctor-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={dict.common.searchPlaceholder}
          />
        </div>
        <div>
          <label
            htmlFor="doctor-department-filter"
            className="mb-1.5 block text-sm font-medium text-slate-800"
          >
            {dict.nav.departments}
          </label>
          <select
            id="doctor-department-filter"
            value={selectedDepartment}
            onChange={(e) => setSelectedDepartment(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            <option value="">{dict.common.allDepartments}</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.slug}>
                {dept.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p role="status" className="rounded-lg border border-slate-200 p-8 text-center text-slate-600">
          {dict.common.noResults}
        </p>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((doc) => (
            <Card key={doc.id} data-testid={`doctor-card-${doc.slug}`} className="flex flex-col justify-between">
              <div>
                <Badge>{doc.departmentName}</Badge>
                <h2 className="mt-3 text-lg font-bold text-slate-900">{doc.fullName}</h2>
                <p className="text-sm font-medium text-sky-800">{doc.specialization}</p>
                <p className="mt-1 text-xs text-slate-600">{doc.qualification}</p>
                <dl className="mt-4 space-y-1 text-sm text-slate-700">
                  <div>
                    <dt className="inline font-medium">{dict.common.experience}: </dt>
                    <dd className="inline">{doc.experienceYears}+</dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">{dict.common.consultationFee}: </dt>
                    <dd className="inline">{formatInrFromPaise(doc.consultationFeeInr * 100)}</dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">{dict.common.timings}: </dt>
                    <dd className="inline">{doc.timingsSummary}</dd>
                  </div>
                </dl>
              </div>
              <div className="mt-5">
                <Link
                  href={`/${locale}/doctors/${doc.slug}`}
                  className="inline-flex w-full items-center justify-center rounded-md bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
                >
                  {dict.common.viewProfile}
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
