import { DecimalPipe } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import {
  calculateMortgage,
  createId,
  maxAmortizableAt,
} from '../../../domain/mortgage/mortgage-calculator';
import type {
  Amortization,
  Bonus,
  BonusInterval,
  CancellationFees,
  FeeTier,
  Mortgage,
  MortgageResult,
  Scenario,
} from '../../../domain/mortgage/mortgage.model';
import {
  ScenarioValidationOptions,
  mortgageFieldErrors,
  validateAmortization,
  validateBonus,
  validateCancellationFees,
  validateMonthlyBudget,
  validateMortgage,
  validateScenario,
} from '../../../domain/mortgage/mortgage-validation';

const currencyFormatter = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const amortizationColors = ['#dcc084', '#8bbde0', '#8fc8aa', '#ee9c96', '#c7a6c9', '#aeb8c4'];

@Component({
  selector: 'app-mortgage-form',
  imports: [DecimalPipe, FormsModule, MatCheckboxModule, MatIconModule],
  templateUrl: './mortgage-form.html',
})
export class MortgageFormComponent implements OnChanges {
  @Input({ required: true }) draft!: Mortgage;
  @Input({ required: true }) scenario!: Scenario;
  @Input() editingId: string | null = null;
  @Input() saveError = '';
  @Input() saving = false;
  @Output() saveRequested = new EventEmitter<void>();
  @Output() notify = new EventEmitter<string>();

  contractScenarioIdDraft = '';
  contractDatesDraft = { signingDate: '', firstPaymentDate: '' };
  submitted = false;
  errors: Partial<Record<'contract' | 'fee' | 'bonus' | 'interval' | 'budget' | 'amortization', string>> = {};

  get fieldErrors() {
    return this.submitted ? mortgageFieldErrors(this.draft) : {};
  }

  submit(terms: HTMLDetailsElement): void {
    this.submitted = true;
    const invalidFields = Object.keys(this.fieldErrors);
    if (invalidFields.length) {
      terms.open = true;
      terms.querySelector<HTMLInputElement>(
        invalidFields.map((field) => `input[name="${field}"]`).join(','),
      )?.focus();
    }
    this.saveRequested.emit();
  }
  bonusDraft: {
    name: string;
    interestReduction: number;
    annualCost: number;
    startMonth: number;
    endMonth: number | null;
    prorateCost?: boolean;
  } = {
    name: '',
    interestReduction: 0.2,
    annualCost: 0,
    startMonth: 1,
    endMonth: null as number | null,
    prorateCost: true,
  };
  bonusIntervalsDraft: { startMonth: number; endMonth: number | null }[] = [];
  editingBonusId: string | null = null;
  amortizationDraft = {
    name: '',
    type: 'single' as 'single' | 'recurring',
    reductionType: 'payment' as 'term' | 'payment',
    amount: 1000,
    month: 12,
    frequencyMonths: 12,
  };
  feeDraft = {
    type: 'partial' as 'partial' | 'total',
    fromMonth: 1,
    toMonth: null as number | null,
    percent: 0,
  };

  private draftCache: { snapshot: string; result: MortgageResult | null } | null = null;

  ngOnChanges(changes: SimpleChanges = {}): void {
    if (changes['draft']) {
      this.submitted = false;
      this.errors = {};
    }
    const tracking = this.draft?.contractedTracking;
    this.contractScenarioIdDraft = tracking?.scenarioId ?? this.scenario?.id ?? '';
    this.contractDatesDraft = {
      signingDate: tracking?.signingDate ?? '',
      firstPaymentDate: tracking?.firstPaymentDate ?? '',
    };
    if (changes['scenario'] && !changes['scenario'].firstChange) this.cancelBonusEdit();
  }

  contractedScenarioName(): string {
    return (
      this.draft.scenarios.find(
        (scenario) => scenario.id === this.draft.contractedTracking?.scenarioId,
      )?.name ?? 'Escenario no disponible'
    );
  }

  markScenarioAsContracted(): void {
    this.errors.contract = '';
    const { signingDate, firstPaymentDate } = this.contractDatesDraft;
    if (!this.draft.scenarios.some((item) => item.id === this.contractScenarioIdDraft)) {
      this.errors.contract = 'Selecciona un escenario válido para el seguimiento.';
      return;
    }
    if (!signingDate || !firstPaymentDate) {
      this.errors.contract = 'Indica la fecha de firma y la fecha de la primera cuota.';
      return;
    }
    if (firstPaymentDate < signingDate) {
      this.errors.contract = 'La fecha de la primera cuota no puede ser anterior a la fecha de firma.';
      return;
    }
    this.draft.contractedTracking = {
      scenarioId: this.contractScenarioIdDraft,
      signingDate,
      firstPaymentDate,
      verifiedAmortizations: [],
    };
    this.notify.emit('Hipoteca marcada como contratada. Guarda la oferta para conservar el cambio.');
  }

  bonusIntervals(bonus: Bonus): BonusInterval[] {
    return (
      bonus.intervals ?? [
        {
          startMonth: bonus.startMonth ?? 1,
          ...(bonus.endMonth !== undefined ? { endMonth: bonus.endMonth } : {}),
        },
      ]
    );
  }

  bonusIntervalLabel(bonus: Bonus): string {
    return this.bonusIntervals(bonus)
      .map(
        (interval) =>
          `${this.monthLabel(interval.startMonth)}–${interval.endMonth === undefined ? 'Fin' : this.monthLabel(interval.endMonth)}`,
      )
      .join(', ');
  }

  monthLabel(month: number): string {
    const firstPaymentDate = this.draft.contractedTracking?.firstPaymentDate;
    if (!firstPaymentDate) return `Mes ${month}`;
    const [year, monthOfYear] = firstPaymentDate.split('-').map(Number);
    const date = new Date(Date.UTC(year, monthOfYear - 1 + month - 1, 1));
    return new Intl.DateTimeFormat('es-ES', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  addBonusInterval(): void {
    this.errors.interval = '';
    if (this.bonusIntervalsDraft.length === 0) {
      if (this.bonusDraft.endMonth === null) {
        this.errors.interval = 'Indica un mes final antes de añadir otro intervalo.';
        return;
      }
      this.bonusIntervalsDraft = [
        { startMonth: this.bonusDraft.startMonth, endMonth: this.bonusDraft.endMonth },
        { startMonth: this.bonusDraft.endMonth + 1, endMonth: null },
      ];
      return;
    }
    const lastInterval = this.bonusIntervalsDraft[this.bonusIntervalsDraft.length - 1];
    if (lastInterval.endMonth === null) {
      this.errors.interval = 'Indica un mes final en el último intervalo antes de añadir otro.';
      return;
    }
    this.bonusIntervalsDraft = [
      ...this.bonusIntervalsDraft,
      { startMonth: lastInterval.endMonth + 1, endMonth: null },
    ];
  }

  removeBonusInterval(index: number): void {
    if (this.bonusIntervalsDraft.length <= 1) return;
    this.bonusIntervalsDraft = this.bonusIntervalsDraft.filter(
      (_interval, intervalIndex) => intervalIndex !== index,
    );
  }

  setBonusIntervalField(
    index: number,
    field: 'startMonth' | 'endMonth',
    event: Event,
  ): void {
    if (!(event.currentTarget instanceof HTMLInputElement)) return;
    const input = event.currentTarget;
    const value =
      field === 'endMonth' && input.value === ''
        ? null
        : Number.isFinite(input.valueAsNumber)
          ? input.valueAsNumber
          : 0;
    this.bonusIntervalsDraft = this.bonusIntervalsDraft.map((interval, intervalIndex) =>
      intervalIndex === index ? { ...interval, [field]: value } : interval,
    );
  }

  currency(value: number): string {
    return currencyFormatter.format(value);
  }

  rateTypeLabel(type: Mortgage['rateType']): string {
    return type === 'fixed' ? 'Fija' : 'Variable';
  }

  amortizationColor(scenario: Scenario, id: string): string {
    const index = scenario.amortizations.findIndex((item) => item.id === id);
    return amortizationColors[(index < 0 ? 0 : index) % amortizationColors.length];
  }

  /** Resultado del borrador; null mientras el borrador no es válido */
  get draftResult(): MortgageResult | null {
    const snapshot = JSON.stringify([this.draft, this.scenario]);
    if (this.draftCache?.snapshot !== snapshot) {
      this.draftCache = {
        snapshot,
        result: validateMortgage(this.draft) ? null : calculateMortgage(this.draft, this.scenario),
      };
    }
    return this.draftCache.result;
  }

  draftAmortizationInterestSavings(id: string): number | null {
    return (
      this.draftResult?.amortizationInterestSavings.find((item) => item.id === id)?.savings ?? null
    );
  }

  feeTiers(type: 'partial' | 'total'): FeeTier[] {
    return this.draft.cancellationFees[type];
  }

  addFeeTier(): void {
    this.errors.fee = '';
    const { type, fromMonth, toMonth, percent } = this.feeDraft;
    const fees = this.draft.cancellationFees;
    const candidate: CancellationFees = {
      ...fees,
      [type]: [...fees[type], { fromMonth, percent, ...(toMonth !== null ? { toMonth } : {}) }],
    };
    const error = validateCancellationFees(candidate);
    if (error) {
      this.errors.fee = error;
      return;
    }
    this.draft.cancellationFees = candidate;
    this.feeDraft = { type, fromMonth: 1, toMonth: null, percent: 0 };
  }

  removeFeeTier(type: 'partial' | 'total', index: number): void {
    this.draft.cancellationFees = {
      ...this.draft.cancellationFees,
      [type]: this.draft.cancellationFees[type].filter((_tier, tierIndex) => tierIndex !== index),
    };
  }

  loadLegalExample(): void {
    let tiers: FeeTier[];
    if (this.draft.rateType === 'fixed') {
      tiers = [
        { fromMonth: 1, toMonth: 120, percent: 2 },
        { fromMonth: 121, percent: 1.5 },
      ];
    } else {
      const fiveYearLimit = window.confirm(
        '¿Quieres usar el ejemplo alternativo del 0,15 % durante los primeros 5 años? Pulsa Cancelar para usar el 0,25 % durante los primeros 3 años.',
      );
      tiers = fiveYearLimit
        ? [{ fromMonth: 1, toMonth: 60, percent: 0.15 }]
        : [{ fromMonth: 1, toMonth: 36, percent: 0.25 }];
    }
    this.draft.cancellationFees = {
      partial: structuredClone(tiers),
      total: structuredClone(tiers),
    };
    this.notify.emit(
      'Ejemplo orientativo basado en la Ley 5/2019. Revisa tu contrato: los límites y condiciones pueden variar.',
    );
  }

  addBonus(): void {
    this.errors.bonus = '';
    this.errors.interval = '';
    const bonus = this.bonusDraft;
    const intervals =
      this.bonusIntervalsDraft.length > 0
        ? this.bonusIntervalsDraft.map((interval) => ({
            startMonth: interval.startMonth,
            ...(interval.endMonth !== null ? { endMonth: interval.endMonth } : {}),
          }))
        : [
            {
              startMonth: bonus.startMonth,
              ...(bonus.endMonth !== null ? { endMonth: bonus.endMonth } : {}),
            },
          ];
    const error = validateBonus({
      name: bonus.name,
      interestReduction: bonus.interestReduction,
      annualCost: bonus.annualCost,
      intervals,
      prorateCost: bonus.prorateCost ?? true,
    });
    if (error) {
      this.errors.bonus = error;
      return;
    }
    const candidate: Scenario = {
      ...this.scenario,
      bonuses: this.editingBonusId
        ? this.scenario.bonuses.map((item) =>
            item.id === this.editingBonusId
              ? this.bonusValue(bonus, intervals, item.id, item.active)
              : item,
          )
        : [
            ...this.scenario.bonuses,
            this.bonusValue(bonus, intervals, createId(), true),
          ],
    };
    if (!this.updateScenario('bonus', candidate)) return;
    this.resetBonusDraft();
  }

  editBonus(id: string): void {
    const bonus = this.scenario.bonuses.find((item) => item.id === id);
    if (!bonus) return;
    const intervals = this.bonusIntervals(bonus);
    const firstInterval = intervals[0];
    this.editingBonusId = bonus.id;
    this.bonusDraft = {
      name: bonus.name,
      interestReduction: bonus.interestReduction,
      annualCost: bonus.annualCost,
      startMonth: firstInterval.startMonth,
      endMonth: firstInterval.endMonth ?? null,
      prorateCost: bonus.prorateCost ?? true,
    };
    this.bonusIntervalsDraft = intervals.map((interval) => ({
      startMonth: interval.startMonth,
      endMonth: interval.endMonth ?? null,
    }));
  }

  cancelBonusEdit(): void {
    this.resetBonusDraft();
  }

  removeBonus(id: string): void {
    if (this.editingBonusId === id) this.resetBonusDraft();
    this.updateScenario('bonus', {
      ...this.scenario,
      bonuses: this.scenario.bonuses.filter((bonus) => bonus.id !== id),
    });
  }

  setBonusActive(id: string, active: boolean): void {
    this.updateScenario('bonus', {
      ...this.scenario,
      bonuses: this.scenario.bonuses.map((bonus) =>
        bonus.id === id ? { ...bonus, active } : bonus,
      ),
    });
  }

  private bonusValue(
    bonus: typeof this.bonusDraft,
    intervals: BonusInterval[],
    id: string,
    active: boolean,
  ): Bonus {
    const firstInterval = intervals[0];
    return {
      id,
      name: bonus.name.trim(),
      active,
      interestReduction: bonus.interestReduction,
      annualCost: bonus.annualCost,
      intervals,
      prorateCost: bonus.prorateCost ?? true,
      startMonth: firstInterval.startMonth,
      ...(firstInterval.endMonth !== undefined ? { endMonth: firstInterval.endMonth } : {}),
    };
  }

  private resetBonusDraft(): void {
    this.errors.bonus = '';
    this.errors.interval = '';
    this.editingBonusId = null;
    this.bonusDraft = {
      name: '',
      interestReduction: 0.2,
      annualCost: 0,
      startMonth: 1,
      endMonth: null,
      prorateCost: true,
    };
    this.bonusIntervalsDraft = [];
  }

  setMonthlyBudgetEnabled(event: Event): void {
    if (!(event.currentTarget instanceof HTMLInputElement)) return;
    const input = event.currentTarget;
    const wasEnabled = Boolean(this.scenario.monthlyBudget);
    const enabled = input.checked;
    const candidate = {
      ...this.scenario,
      ...(enabled
        ? { monthlyBudget: { amount: 1000, startMonth: 1 } }
        : { monthlyBudget: undefined }),
    };
    if (!this.updateScenario('budget', candidate, { messageContext: 'scenario-change' })) {
      input.checked = wasEnabled;
    }
  }

  setMonthlyBudgetField(field: 'amount' | 'startMonth' | 'endMonth', event: Event): void {
    if (!(event.currentTarget instanceof HTMLInputElement) || !this.scenario.monthlyBudget) return;
    const input = event.currentTarget;
    const previousValue =
      field === 'endMonth'
        ? (this.scenario.monthlyBudget.endMonth?.toString() ?? '')
        : this.scenario.monthlyBudget[field].toString();
    const value = input.valueAsNumber;
    const monthlyBudget = { ...this.scenario.monthlyBudget };
    if (field === 'amount') monthlyBudget.amount = Number.isFinite(value) ? value : 0;
    if (field === 'startMonth') monthlyBudget.startMonth = Number.isFinite(value) ? value : 0;
    if (field === 'endMonth') {
      if (input.value === '') delete monthlyBudget.endMonth;
      else monthlyBudget.endMonth = Number.isFinite(value) ? value : 0;
    }
    const candidate = { ...this.scenario, monthlyBudget };
    const error = validateMonthlyBudget(monthlyBudget);
    if (error) {
      this.errors.budget = error;
      this.replaceScenario(candidate);
      return;
    }
    if (!this.updateScenario('budget', candidate, { messageContext: 'scenario-change' })) {
      input.value = previousValue;
    }
  }

  setAmortizationMode(event: Event): void {
    if (!(event.currentTarget instanceof HTMLSelectElement)) return;
    const mode = event.currentTarget.value;
    if (mode !== 'reduceInstallment' && mode !== 'reduceTerm') return;
    const previousMode = this.scenario.mode;
    if (!this.updateScenario('budget', { ...this.scenario, mode }, { messageContext: 'scenario-change' })) {
      event.currentTarget.value = previousMode;
    }
  }

  maxAmortizableAmount(): number {
    return maxAmortizableAt(this.draft, this.scenario, this.amortizationDraft.month) / 100;
  }

  fillTotalCancellation(): void {
    this.errors.amortization = '';
    const amount = this.maxAmortizableAmount();
    if (amount <= 0) {
      this.errors.amortization =
        `La hipoteca ya está cancelada o termina antes del mes ${this.amortizationDraft.month}.`;
      return;
    }
    this.amortizationDraft.type = 'single';
    this.amortizationDraft.amount = amount;
    this.amortizationDraft.name = 'Cancelación total';
  }

  addAmortization(): void {
    this.errors.amortization = '';
    const item = this.amortizationDraft;
    const error = validateAmortization(item);
    if (error) {
      this.errors.amortization = error;
      return;
    }
    const added: Amortization = {
      id: createId(),
      name: item.name.trim() || `Amortización ${this.scenario.amortizations.length + 1}`,
      active: true,
      type: item.type,
      reductionType: item.reductionType,
      amount: item.amount,
      month: item.month,
      ...(item.type === 'recurring' ? { frequencyMonths: item.frequencyMonths } : {}),
    };
    const candidate: Scenario = {
      ...this.scenario,
      amortizations: [...this.scenario.amortizations, added],
    };
    if (!this.updateScenario('amortization', candidate, { changedAmortizationId: added.id })) return;
    if (item.month > this.draft.years * 12) {
      this.notify.emit(
        `La amortización cae en el mes ${item.month}, fuera del plazo de la hipoteca; no tendrá efecto.`,
      );
    }
    this.amortizationDraft.name = '';
  }

  removeAmortization(id: string): void {
    this.updateScenario('amortization', {
      ...this.scenario,
      amortizations: this.scenario.amortizations.filter((item) => item.id !== id),
    });
  }

  setAmortizationActive(id: string, active: boolean): void {
    const candidate: Scenario = {
      ...this.scenario,
      amortizations: this.scenario.amortizations.map((item) =>
        item.id === id ? { ...item, active } : item,
      ),
    };
    this.updateScenario('amortization', candidate, active ? { changedAmortizationId: id } : {});
  }

  private updateScenario(
    section: 'bonus' | 'budget' | 'amortization',
    candidate: Scenario,
    options: ScenarioValidationOptions = {},
  ): boolean {
    const error = validateScenario(this.draft, candidate, options);
    this.errors[section] = error ?? '';
    if (error) {
      return false;
    }
    this.draft.scenarios = this.draft.scenarios.map((scenario) =>
      scenario.id === candidate.id ? candidate : scenario,
    );
    this.scenario = candidate;
    return true;
  }

  private replaceScenario(candidate: Scenario): void {
    this.draft.scenarios = this.draft.scenarios.map((scenario) =>
      scenario.id === candidate.id ? candidate : scenario,
    );
    this.scenario = candidate;
  }
}
