import { verifyAmortizationOccurrence } from './contracted-tracking';
import type { ContractedTracking } from './mortgage.model';

describe('contracted-tracking', () => {
  it('updates one verified occurrence and marks only later verified months as pending', () => {
    const tracking: ContractedTracking = {
      scenarioId: 'scenario',
      signingDate: '2025-01-10',
      firstPaymentDate: '2025-02-01',
      verifiedAmortizations: [
        { amortizationId: 'first', month: 8, amount: 100, status: 'verified' },
        { amortizationId: 'first', month: 10, amount: 200, status: 'verified' },
        { amortizationId: 'second', month: 10, amount: 150, status: 'verified' },
        { amortizationId: 'first', month: 12, amount: 300, status: 'verified' },
      ],
    };

    const updated = verifyAmortizationOccurrence(tracking, 'first', 10, 250);

    expect(updated.verifiedAmortizations).toEqual([
      { amortizationId: 'first', month: 8, amount: 100, status: 'verified' },
      { amortizationId: 'second', month: 10, amount: 150, status: 'verified' },
      { amortizationId: 'first', month: 12, amount: 300, status: 'pending' },
      { amortizationId: 'first', month: 10, amount: 250, status: 'verified' },
    ]);
    expect(tracking.verifiedAmortizations[1].amount).toBe(200);
  });

  it('rejects invalid occurrence input instead of storing it', () => {
    const tracking: ContractedTracking = {
      scenarioId: 'scenario',
      signingDate: '2025-01-10',
      firstPaymentDate: '2025-02-01',
      verifiedAmortizations: [],
    };

    expect(() => verifyAmortizationOccurrence(tracking, '', 1, 100)).toThrow(RangeError);
    expect(() => verifyAmortizationOccurrence(tracking, 'extra', 0, 100)).toThrow(RangeError);
    expect(() => verifyAmortizationOccurrence(tracking, 'extra', 1, 0)).toThrow(RangeError);
  });
});
