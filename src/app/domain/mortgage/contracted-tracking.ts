import type { ContractedTracking } from './mortgage.model';

export function verifyAmortizationOccurrence(
  tracking: ContractedTracking,
  amortizationId: string,
  month: number,
  amount: number,
): ContractedTracking {
  if (!amortizationId || !Number.isInteger(month) || month < 1 || !Number.isFinite(amount) || amount <= 0) {
    throw new RangeError('La ocurrencia verificada debe tener amortización, mes e importe válidos.');
  }

  const verifiedAmortizations = tracking.verifiedAmortizations
    .filter((item) => item.amortizationId !== amortizationId || item.month !== month)
    .map((item) =>
      item.status === 'verified' && item.month > month ? { ...item, status: 'pending' as const } : item,
    );
  verifiedAmortizations.push({
    amortizationId,
    month,
    amount,
    status: 'verified',
  });

  return { ...tracking, verifiedAmortizations };
}
