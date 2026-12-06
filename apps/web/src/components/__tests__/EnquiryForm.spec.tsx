import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EnquiryForm } from '../contact/EnquiryForm';

describe('EnquiryForm', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('requires explicit DPDP consent and valid fields before submitting', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ referenceNo: 'ENQ-MOCK-101' }),
    } as Response);
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<EnquiryForm locale="en" departments={[]} apiBaseUrl="http://localhost:4100/api/v1" />);

    fireEvent.click(screen.getByRole('button', { name: /Submit Enquiry/i }));
    await waitFor(() => {
      expect(screen.getByText(/Explicit DPDP consent is required/i)).toBeInTheDocument();
    });
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Neha Verma' } });
    fireEvent.change(screen.getByLabelText(/Mobile Number/i), { target: { value: '9876543210' } });
    fireEvent.change(screen.getByLabelText(/Your Message/i), {
      target: { value: 'Please share cardiology OPD consultation timings.' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Submit Enquiry/i }));

    await waitFor(() => {
      expect(screen.getByTestId('enquiry-success')).toHaveTextContent('ENQ-MOCK-101');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
