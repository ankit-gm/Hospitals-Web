import { fireEvent, render, screen } from '@testing-library/react';
import { PublicDepartmentDto, PublicDoctorDto } from '@hospital-website/shared';
import { DoctorDirectoryClient } from '../doctors/DoctorDirectoryClient';

const departments: PublicDepartmentDto[] = [
  {
    id: 'dept-card',
    hmsDepartmentId: 'hms-dept-card',
    code: 'CARD',
    slug: 'cardiology',
    name: 'Cardiology',
    summary: 'Heart care',
    isFeatured: true,
    displayOrder: 1,
  },
  {
    id: 'dept-neur',
    hmsDepartmentId: 'hms-dept-neur',
    code: 'NEUR',
    slug: 'neurology',
    name: 'Neurology',
    summary: 'Brain care',
    isFeatured: true,
    displayOrder: 2,
  },
];

const doctors: PublicDoctorDto[] = [
  {
    id: 'doc-1',
    hmsDoctorId: 'hms-1',
    slug: 'dr-marcus-smith',
    fullName: 'Dr. Marcus Smith',
    designation: 'Director',
    specialization: 'Interventional Cardiology',
    qualification: 'MBBS, MD, FACC',
    experienceYears: 18,
    consultationFeeInr: 800,
    languagesSpoken: 'English, Hindi',
    timingsSummary: 'Mon-Sat 9:30 AM',
    bioText: 'Heart specialist',
    departmentId: 'dept-card',
    departmentSlug: 'cardiology',
    departmentName: 'Cardiology',
    isFeatured: true,
  },
  {
    id: 'doc-2',
    hmsDoctorId: 'hms-2',
    slug: 'dr-priya-nair',
    fullName: 'Dr. Priya Nair',
    designation: 'Head',
    specialization: 'Stroke & Neuro-Electrophysiology',
    qualification: 'MBBS, MD, DM',
    experienceYears: 13,
    consultationFeeInr: 900,
    languagesSpoken: 'English, Hindi',
    timingsSummary: 'Mon-Sat 11:00 AM',
    bioText: 'Stroke specialist',
    departmentId: 'dept-neur',
    departmentSlug: 'neurology',
    departmentName: 'Neurology',
    isFeatured: true,
  },
];

describe('DoctorDirectoryClient', () => {
  it('filters doctors by search text and department dropdown', () => {
    render(
      <DoctorDirectoryClient
        locale="en"
        doctors={doctors}
        departments={departments}
      />,
    );

    expect(screen.getByText('Dr. Marcus Smith')).toBeInTheDocument();
    expect(screen.getByText('Dr. Priya Nair')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Departments$/i), {
      target: { value: 'neurology' },
    });
    expect(screen.queryByText('Dr. Marcus Smith')).not.toBeInTheDocument();
    expect(screen.getByText('Dr. Priya Nair')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Departments$/i), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByLabelText(/Search doctors/i), {
      target: { value: 'Marcus' },
    });
    expect(screen.getByText('Dr. Marcus Smith')).toBeInTheDocument();
    expect(screen.queryByText('Dr. Priya Nair')).not.toBeInTheDocument();
  });
});
