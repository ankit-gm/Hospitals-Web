import { z } from 'zod';
import { IndianMobileSchema } from '../validators/india';

export const EnquiryTypeSchema = z.enum([
  'GENERAL',
  'CALLBACK',
  'PACKAGE',
  'CORPORATE',
  'CAREER',
]);

export const CreateEnquirySchema = z.object({
  type: EnquiryTypeSchema,
  name: z.string().trim().min(2).max(120),
  mobile: IndianMobileSchema,
  email: z.string().trim().email().optional().or(z.literal('')),
  departmentSlug: z.string().trim().max(80).optional(),
  message: z.string().trim().min(10).max(2000),
  dpdpConsent: z.literal(true, {
    errorMap: () => ({ message: 'Explicit DPDP consent is required' }),
  }),
  captchaToken: z.string().min(1, 'CAPTCHA verification is required'),
});

export const CreateFeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  departmentSlug: z.string().trim().max(80).optional(),
  doctorId: z.string().trim().max(80).optional(),
  comment: z.string().trim().max(2000).optional(),
  dpdpConsent: z.literal(true, {
    errorMap: () => ({ message: 'Explicit DPDP consent is required' }),
  }),
  captchaToken: z.string().min(1, 'CAPTCHA verification is required'),
});

export const CreateSlotLockSchema = z.object({
  doctorId: z.string().min(1),
  branchId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Start time must be HH:MM'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'End time must be HH:MM'),
});

export const ReleaseSlotLockSchema = z.object({
  ownerToken: z.string().min(1),
});

export const BookingOtpRequestSchema = z.object({
  mobile: IndianMobileSchema,
  captchaToken: z.string().min(1),
});

export const BookingOtpVerifySchema = z.object({
  mobile: IndianMobileSchema,
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP'),
});

export const CreateBookingSchema = z.object({
  lockToken: z.string().min(1),
  ownerToken: z.string().min(1),
  bookingOtpToken: z.string().min(1),
  departmentId: z.string().min(1),
  doctorId: z.string().min(1),
  branchId: z.string().min(1),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  uhid: z.string().trim().max(40).optional(),
  mobile: IndianMobileSchema,
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  reason: z.string().trim().min(3).max(500),
  payAtBooking: z.boolean().default(false),
  dpdpConsent: z.literal(true, {
    errorMap: () => ({ message: 'Explicit DPDP consent is required' }),
  }),
});

export const RescheduleBookingSchema = z.object({
  lockToken: z.string().min(1),
  ownerToken: z.string().min(1),
  bookingOtpToken: z.string().min(1),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  reason: z.string().trim().min(3).max(500),
});

export const CancelBookingSchema = z.object({
  bookingOtpToken: z.string().min(1),
  reason: z.string().trim().min(3).max(500),
});

export const PortalLoginOtpVerifySchema = z.object({
  mobile: IndianMobileSchema,
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP'),
  dpdpConsent: z.literal(true, {
    errorMap: () => ({ message: 'Explicit DPDP consent is required' }),
  }),
});

export const LinkFamilyMemberSchema = z.object({
  uhid: z.string().trim().min(4).max(40),
  mobile: IndianMobileSchema,
  relationship: z.enum(['SELF', 'SPOUSE', 'CHILD', 'PARENT', 'OTHER']).default('OTHER'),
  displayName: z.string().trim().min(1).max(120).optional(),
});

export const GenerateReportPdfSchema = z.object({
  type: z.enum(['lab', 'prescription', 'radiology']),
  recordId: z.string().min(1).max(120),
});

export const JoinTeleconsultSchema = z.object({
  appointmentId: z.string().min(1).max(120),
});

export const WithdrawConsentSchema = z.object({
  purpose: z.enum(['APPOINTMENT_BOOKING', 'PORTAL_ACCESS', 'ENQUIRY', 'FEEDBACK', 'MARKETING']),
});

export const DpdpRequestSchema = z.object({
  notes: z.string().trim().max(500).optional(),
});

export const CreatePaymentOrderSchema = z.object({
  invoiceId: z.string().min(1).max(120),
  paymentType: z.enum(['FULL', 'PARTIAL']).default('FULL'),
  partialAmountPaise: z.number().int().positive().max(100_000_000).optional(),
  // Optional client-echoed amount; strictly validated against HMS server balance on FULL or rejected if tampered
  expectedAmountPaise: z.number().int().positive().optional(),
});

export const VerifyPaymentCheckoutSchema = z.object({
  razorpayOrderId: z.string().min(1).max(120),
  razorpayPaymentId: z.string().min(1).max(120),
  razorpaySignature: z.string().min(1).max(256),
});

export const RefundPaymentSchema = z.object({
  amountPaise: z.number().int().positive().max(100_000_000).optional(),
  reason: z.string().trim().min(3).max(500),
  totpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Fresh 6-digit 2FA code required for refunds')
    .optional(),
  recoveryCode: z.string().trim().min(8).max(32).optional(),
});

export const StaffLoginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(200),
});

export const StaffTotpVerifySchema = z.object({
  challengeToken: z.string().min(16).max(1024),
  totpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, '6-digit TOTP code required')
    .optional(),
  recoveryCode: z.string().trim().min(8).max(32).optional(),
});

export const StaffEnrollConfirmSchema = z.object({
  challengeToken: z.string().min(16).max(1024).optional(),
  totpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, '6-digit TOTP code required'),
});

export const RefundApprovalDecisionSchema = z.object({
  approve: z.boolean().default(true),
  rejectedReason: z.string().trim().min(3).max(300).optional(),
  totpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Fresh 6-digit 2FA code required for approval')
    .optional(),
  recoveryCode: z.string().trim().min(8).max(32).optional(),
});

export const StaffCreateAccountSchema = z.object({
  email: z.string().trim().email().max(160),
  fullName: z.string().trim().min(2).max(120),
  role: z.enum(['ADMIN', 'FINANCE', 'FRONT_DESK', 'EDITOR']),
  password: z.string().min(12).max(200),
});

export type CreateEnquiryInput = z.infer<typeof CreateEnquirySchema>;
export type CreateFeedbackInput = z.infer<typeof CreateFeedbackSchema>;
export type CreateSlotLockInput = z.infer<typeof CreateSlotLockSchema>;
export type ReleaseSlotLockInput = z.infer<typeof ReleaseSlotLockSchema>;
export type BookingOtpRequestInput = z.infer<typeof BookingOtpRequestSchema>;
export type BookingOtpVerifyInput = z.infer<typeof BookingOtpVerifySchema>;
export type CreateBookingInput = z.infer<typeof CreateBookingSchema>;
export type RescheduleBookingInput = z.infer<typeof RescheduleBookingSchema>;
export type CancelBookingInput = z.infer<typeof CancelBookingSchema>;
export type PortalLoginOtpVerifyInput = z.infer<typeof PortalLoginOtpVerifySchema>;
export type LinkFamilyMemberInput = z.infer<typeof LinkFamilyMemberSchema>;
export type GenerateReportPdfInput = z.infer<typeof GenerateReportPdfSchema>;
export type JoinTeleconsultInput = z.infer<typeof JoinTeleconsultSchema>;
export type WithdrawConsentInput = z.infer<typeof WithdrawConsentSchema>;
export type DpdpRequestInput = z.infer<typeof DpdpRequestSchema>;
export type CreatePaymentOrderInput = z.infer<typeof CreatePaymentOrderSchema>;
export type VerifyPaymentCheckoutInput = z.infer<typeof VerifyPaymentCheckoutSchema>;
export type RefundPaymentInput = z.infer<typeof RefundPaymentSchema>;
export type StaffLoginInput = z.infer<typeof StaffLoginSchema>;
export type StaffTotpVerifyInput = z.infer<typeof StaffTotpVerifySchema>;
export type StaffEnrollConfirmSchemaInput = z.infer<typeof StaffEnrollConfirmSchema>;
export type RefundApprovalDecisionInput = z.infer<typeof RefundApprovalDecisionSchema>;
export type StaffCreateAccountInput = z.infer<typeof StaffCreateAccountSchema>;
