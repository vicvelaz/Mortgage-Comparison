import { calculateContractedMortgage, calculateMortgage } from './mortgage-calculator';
import type { Mortgage, Scenario } from './mortgage.model';

function mortgage(overrides: Partial<Mortgage> = {}): Mortgage {
  const scenario: Scenario = {
    id: 'scenario',
    name: 'Base',
    bonuses: [],
    amortizations: [],
    mode: 'reduceInstallment',
  };
  return {
    id: 'mortgage',
    name: 'Hipoteca',
    bank: 'Banco',
    amount: 100000,
    years: 30,
    interestRate: 3,
    rateType: 'fixed',
    cancellationFees: { partial: [], total: [] },
    scenarios: [scenario],
    updatedAt: new Date(0).toISOString(),
    ...overrides,
  };
}

describe('mortgage-calculator tracking inputs', () => {
  it('applies bonus rates and monthly costs only inside each inclusive interval', () => {
    const offer = mortgage({ years: 2 });
    const scenario: Scenario = {
      ...offer.scenarios[0],
      bonuses: [
        {
          id: 'bonus',
          name: 'Temporal',
          active: true,
          interestReduction: 1,
          annualCost: 120,
          intervals: [
            { startMonth: 1, endMonth: 1 },
            { startMonth: 3, endMonth: 3 },
          ],
        },
      ],
    };

    const result = calculateMortgage(offer, scenario);
    const baseline = calculateMortgage(offer, offer.scenarios[0]);

    expect(result.rows.slice(0, 3).map((row) => row.bonusCost)).toEqual([10, 0, 10]);
    expect(result.rows[0].interest).toBeLessThan(baseline.rows[0].interest);
    expect(result.rows[1].interest).toBeCloseTo(result.rows[0].remainingCapital * 0.03 / 12, 8);
    expect(result.rows[2].interest).toBeLessThan(baseline.rows[2].interest);
  });

  it('includes total-only bonus costs in total cost but excludes them from monthly rows and APR', () => {
    const offer = mortgage({ years: 1 });
    const prorated: Scenario = {
      ...offer.scenarios[0],
      bonuses: [
        {
          id: 'bonus',
          name: 'Coste',
          active: true,
          interestReduction: 0,
          annualCost: 120,
          startMonth: 1,
          endMonth: 12,
        },
      ],
    };
    const totalOnly: Scenario = {
      ...prorated,
      bonuses: prorated.bonuses.map((bonus) => ({ ...bonus, prorateCost: false })),
    };

    const monthlyResult = calculateMortgage(offer, prorated);
    const totalOnlyResult = calculateMortgage(offer, totalOnly);

    expect(totalOnlyResult.bonusCost).toBeCloseTo(120, 8);
    expect(totalOnlyResult.totalOnlyBonusCost).toBeCloseTo(120, 8);
    expect(totalOnlyResult.rows.every((row) => row.bonusCost === 0)).toBe(true);
    expect(totalOnlyResult.totalCost).toBeCloseTo(monthlyResult.totalCost, 8);
    expect(totalOnlyResult.annualPercentageRate).toBeLessThan(monthlyResult.annualPercentageRate);
  });

  it('stops recurring amortizations after the inclusive end month', () => {
    const offer = mortgage({ years: 5 });
    const scenario: Scenario = {
      ...offer.scenarios[0],
      amortizations: [
        {
          id: 'recurring',
          name: 'Periódica',
          active: true,
          type: 'recurring',
          reductionType: 'payment',
          amount: 100,
          month: 1,
          frequencyMonths: 12,
          endMonth: 25,
        },
      ],
    };

    const result = calculateMortgage(offer, scenario);
    const occurrenceMonths = result.rows
      .filter((row) => row.amortizationEvents.some((event) => event.id === 'recurring'))
      .map((row) => row.month);

    expect(occurrenceMonths).toEqual([1, 13, 25]);
  });

  it('keeps the effort target within the ordinary payment plus extra and its fee', () => {
    const offer = mortgage({
      cancellationFees: { partial: [{ fromMonth: 1, percent: 1 }], total: [] },
    });
    const scenario: Scenario = {
      ...offer.scenarios[0],
      mode: 'reduceTerm',
      amortizations: [
        {
          id: 'effort',
          name: 'Por esfuerzo',
          active: true,
          type: 'recurring',
          reductionType: 'term',
          amount: 600,
          month: 1,
          frequencyMonths: 1,
          calculationMode: 'effort',
        },
      ],
    };

    const result = calculateMortgage(offer, scenario);
    const first = result.rows[0];
    const event = first.amortizationEvents[0];
    const outflowCents =
      Math.round(first.payment * 100) + Math.round((event.amount + event.fee) * 100);

    expect(event.amount).toBeGreaterThan(0);
    expect(outflowCents).toBeLessThanOrEqual(60000);
    expect(outflowCents).toBeGreaterThanOrEqual(59999);
  });

  it('does not create an effort amortization when the ordinary payment meets the target', () => {
    const offer = mortgage();
    const ordinaryPayment = calculateMortgage(offer, offer.scenarios[0]).firstPayment;
    const scenario: Scenario = {
      ...offer.scenarios[0],
      amortizations: [
        {
          id: 'effort',
          name: 'Por esfuerzo',
          active: true,
          type: 'recurring',
          reductionType: 'term',
          amount: ordinaryPayment,
          month: 1,
          frequencyMonths: 1,
          calculationMode: 'effort',
        },
      ],
    };

    expect(calculateMortgage(offer, scenario).rows[0].amortizationEvents).toEqual([]);
  });

  it('uses confirmed amounts only for the selected contracted scenario', () => {
    const offer = mortgage();
    const scenario: Scenario = {
      ...offer.scenarios[0],
      amortizations: [
        {
          id: 'recurring',
          name: 'Periódica',
          active: true,
          type: 'recurring',
          reductionType: 'payment',
          amount: 100,
          month: 1,
          frequencyMonths: 1,
        },
      ],
    };
    const trackedOffer: Mortgage = {
      ...offer,
      scenarios: [scenario],
      contractedTracking: {
        scenarioId: scenario.id,
        signingDate: '2025-01-10',
        firstPaymentDate: '2025-02-01',
        verifiedAmortizations: [
          { amortizationId: 'recurring', month: 1, amount: 250, status: 'verified' },
          { amortizationId: 'recurring', month: 2, amount: 300, status: 'pending' },
        ],
      },
    };

    const forecast = calculateMortgage(trackedOffer, scenario);
    const actual = calculateContractedMortgage(trackedOffer, scenario);
    const otherScenario = calculateContractedMortgage(trackedOffer, {
      ...scenario,
      id: 'comparison',
    });

    expect(forecast.rows[0].amortizationEvents[0].amount).toBe(100);
    expect(actual.rows[0].amortizationEvents[0]).toMatchObject({
      amount: 250,
      verified: true,
    });
    expect(actual.rows[1].amortizationEvents[0].amount).toBe(100);
    expect(otherScenario.rows[0].amortizationEvents[0].amount).toBe(100);
  });
});
