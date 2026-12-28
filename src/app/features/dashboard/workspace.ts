import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import type { Chart as ChartInstance } from 'chart.js';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { filter } from 'rxjs';
import {
  calculateContractedMortgage,
  calculateMortgage,
  createId,
  relativeCostPer100,
} from '../../domain/mortgage/mortgage-calculator';
import type {
  Amortization,
  Mortgage,
  MortgageResult,
  Scenario,
} from '../../domain/mortgage/mortgage.model';
import { verifyAmortizationOccurrence } from '../../domain/mortgage/contracted-tracking';
import { MortgageFormComponent } from '../mortgages/mortgage-form/mortgage-form';
import { AmortizationScheduleComponent } from '../mortgages/amortization/amortization-schedule';
import { ChartViewportComponent } from '../../shared/chart-viewport/chart-viewport';
import {
  STORAGE_KEY,
  clearMortgageStorage,
  loadMortgages,
  parseMortgageFile,
  serializeMortgages,
} from '../../data-access/local-storage/mortgage-storage';
import { validateMortgage } from '../../domain/mortgage/mortgage-validation';
import {
  FirebaseAuthService,
  type FirebaseUserSummary,
} from '../../core/auth/firebase-auth';
import { FirebaseMortgageRepository } from '../../data-access/firebase/firebase-mortgage-repository';
const currencyFormatter = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const chartColors = ['#dcc084', '#8bbde0', '#8fc8aa', '#ee9c96'];
const amortizationColors = ['#dcc084', '#8bbde0', '#8fc8aa', '#ee9c96', '#c7a6c9', '#aeb8c4'];
Chart.register(
  BarController,
  BarElement,
  CategoryScale,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
);
Chart.defaults.color = '#aaaab3';
Chart.defaults.borderColor = '#36363e';

type ViewName = 'dashboard' | 'mortgages' | 'comparison' | 'contracted';
type ResultKey = 'totalCost' | 'firstPayment' | 'totalInterest';
type ContractedDialog =
  | { kind: 'details'; month: number }
  | { kind: 'add'; month: number }
  | { kind: 'verify'; month: number; amortizationId: string };

interface ScenarioResult {
  mortgage: Mortgage;
  scenario: Scenario;
  result: MortgageResult;
}

type MortgageMutation =
  | { kind: 'upsert'; mortgage: Mortgage }
  | { kind: 'delete'; mortgageId: string }
  | { kind: 'replace'; previous: Mortgage[] };

export function comparisonMonthLabels(results: readonly { result: MortgageResult }[]): number[] {
  const longest = results.reduce<MortgageResult | null>(
    (best, item) => (!best || item.result.rows.length > best.rows.length ? item.result : best),
    null,
  );
  return longest?.rows.map((row) => row.month) ?? [];
}

function emptyMortgage(): Mortgage {
  return {
    id: createId(),
    name: '',
    bank: '',
    amount: 180000,
    years: 25,
    interestRate: 3.1,
    rateType: 'fixed',
    cancellationFees: { partial: [], total: [] },
    scenarios: [
      {
        id: createId(),
        name: 'Base',
        bonuses: [],
        amortizations: [],
        mode: 'reduceInstallment',
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

function scenarioKey(mortgageId: string, scenarioId: string): string {
  return JSON.stringify([mortgageId, scenarioId]);
}

function differenceInCents(left: number, right: number): number {
  return (Math.round(left * 100) - Math.round(right * 100)) / 100;
}

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : 'Error desconocido.';
}

@Component({
  selector: 'app-workspace',
  imports: [
    DecimalPipe,
    FormsModule,
    NgTemplateOutlet,
    MatCheckboxModule,
    MatIconModule,
    RouterLink,
    AmortizationScheduleComponent,
    MortgageFormComponent,
    ChartViewportComponent,
  ],
  templateUrl: './workspace.html',
})
export class Workspace implements AfterViewInit, OnDestroy {
  @ViewChild('overviewChart') private overviewCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('comparisonChart') private comparisonCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('costChart') private costCanvas?: ElementRef<HTMLCanvasElement>;

  readonly mortgages = signal<Mortgage[]>([]);
  readonly activeView = signal<ViewName>('dashboard');
  readonly sidebarCollapsed = signal(false);
  readonly sidebarDataOpen = signal(false);
  readonly selectedIds = signal<string[]>([]);
  readonly selectedScenarioId = signal('');
  readonly contractedMortgageId = signal<string | null>(null);
  readonly contractedMortgages = computed(() =>
    this.mortgages().filter((mortgage) => mortgage.contractedTracking),
  );
  readonly contractedDetail = computed(() => {
    const mortgage = this.contractedMortgages().find(
      (item) => item.id === this.contractedMortgageId(),
    );
    const tracking = mortgage?.contractedTracking;
    const scenario = mortgage?.scenarios.find((item) => item.id === tracking?.scenarioId);
    if (!mortgage || !scenario) return null;
    return {
      mortgage,
      scenario,
      result: calculateContractedMortgage(mortgage, scenario),
    };
  });
  readonly contractedDialog = signal<ContractedDialog | null>(null);
  contractedAmortizationDraft = {
    name: '',
    amount: 1000,
    reductionType: 'payment' as 'payment' | 'term',
  };
  contractedVerificationAmount = 0;
  readonly status = signal('');
  readonly notificationKind = signal<'success' | 'error' | 'info'>('info');
  readonly saveError = signal('');
  readonly scenarioError = signal('');
  readonly dialogError = signal('');
  readonly guestAccess = signal(false);
  readonly accountReady = signal(false);
  readonly accountError = signal('');
  readonly signingIn = signal(false);
  readonly signingOut = signal(false);
  readonly saving = signal(false);
  readonly workspaceReady = computed(() => {
    const state = this.authentication();
    return state.kind === 'authenticated'
      ? this.accountReady() && state.user.uid === this.activeAccountUid
      : state.kind !== 'loading' && this.guestAccess();
  });
  readonly mortgageResults = computed(() =>
    this.mortgages().flatMap((mortgage) =>
      mortgage.scenarios.map((scenario) => ({
        mortgage,
        scenario,
        result: calculateMortgage(mortgage, scenario),
      })),
    ),
  );
  readonly selectedResults = computed(() =>
    this.mortgageResults().filter(({ mortgage, scenario }) =>
      this.selectedIds().includes(scenarioKey(mortgage.id, scenario.id)),
    ),
  );
  readonly offerGroups = computed(() =>
    this.mortgages().map((mortgage) => ({
      mortgage,
      items: this.mortgageResults().filter((item) => item.mortgage.id === mortgage.id),
    })),
  );
  readonly editingResult = computed(
    () =>
      this.mortgageResults().find(
        ({ mortgage, scenario }) =>
          mortgage.id === this.editingId() && scenario.id === this.selectedScenarioId(),
      ) ?? null,
  );
  readonly cheapest = computed(() => this.lowest('totalCost'));
  readonly smallestPayment = computed(() => this.lowest('firstPayment'));
  readonly leastInterest = computed(() => this.lowest('totalInterest'));
  readonly comparable = computed(() => {
    const rows = this.selectedResults();
    const first = rows[0]?.mortgage;
    return (
      !first ||
      rows.every(
        ({ mortgage }) => mortgage.amount === first.amount && mortgage.years === first.years,
      )
    );
  });
  readonly comparisonDifferences = computed(() => {
    const rows = this.selectedResults();
    const mortgage = rows[0]?.mortgage;
    if (!mortgage || rows.length < 2 || rows.some((item) => item.mortgage.id !== mortgage.id)) {
      return null;
    }
    const baseScenario = mortgage.scenarios[0];
    const base = this.mortgageResults().find(
      (item) => item.mortgage.id === mortgage.id && item.scenario.id === baseScenario?.id,
    );
    if (!base) return null;
    return rows.map((item) => ({
      ...item,
      interestSavings: differenceInCents(base.result.totalInterest, item.result.totalInterest),
      totalCostSavings: differenceInCents(base.result.totalCost, item.result.totalCost),
      monthsSaved: base.result.rows.length - item.result.rows.length,
      initialPaymentDifference: differenceInCents(
        item.result.firstPayment,
        base.result.firstPayment,
      ),
    }));
  });
  readonly lowestRelativeCost = computed(
    () =>
      this.selectedResults()
        .filter((item) => !this.hasUnpaidBalance(item))
        .map((item) => ({ ...item, relativeCost: this.relativeCost(item) }))
        .sort((left, right) => left.relativeCost - right.relativeCost)[0] ?? null,
  );
  readonly totalBonuses = computed(() =>
    this.selectedResults().reduce((total, item) => total + item.result.bonusCost, 0),
  );
  readonly totalSavings = computed(() =>
    this.selectedResults().reduce((total, item) => total + item.result.amortizationSavings, 0),
  );
  readonly lastModified = computed(() => {
    const last = this.mortgages()
      .map((item) => item.updatedAt)
      .sort()
      .at(-1);
    return last
      ? new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(new Date(last))
      : 'Sin datos';
  });

  draft = emptyMortgage();
  editingId = signal<string | null>(null);

  private overviewChart: ChartInstance<'line'> | null = null;
  private comparisonChart: ChartInstance<'line'> | null = null;
  private costChart: ChartInstance<'bar'> | null = null;
  private activeAccountUid: string | null = null;
  private accountTransition = 0;
  private notificationTimer?: ReturnType<typeof setTimeout>;

  get authentication() {
    return this.firebaseAuth.state;
  }

  get accountName(): string {
    const state = this.firebaseAuth.state();
    return state.kind === 'authenticated' ? state.user.displayName?.trim() || 'Cuenta de Google' : '';
  }

  constructor(
    private readonly router: Router,
    private readonly firebaseAuth: FirebaseAuthService,
    private readonly repository: FirebaseMortgageRepository,
  ) {
    this.activeView.set(this.viewFromUrl());
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.activeView.set(this.viewFromUrl()));
    effect(() => {
      const state = this.firebaseAuth.state();
      if (state.kind === 'authenticated') {
        if (this.activeAccountUid !== state.user.uid) void this.loadAccount(state.user);
      } else if (this.activeAccountUid !== null) {
        this.accountTransition += 1;
        this.activeAccountUid = null;
        this.accountReady.set(false);
        this.saving.set(false);
        this.resetWorkspace();
      }
    });
  }

  ngAfterViewInit(): void {
    this.renderCharts();
  }

  ngOnDestroy(): void {
    this.overviewChart?.destroy();
    this.comparisonChart?.destroy();
    this.costChart?.destroy();
    this.accountTransition += 1;
    clearTimeout(this.notificationTimer);
  }

  async signInWithGoogle(): Promise<void> {
    if (this.signingIn()) return;
    this.signingIn.set(true);
    this.accountError.set('');
    try {
      const result = await this.firebaseAuth.signInWithGoogle();
      if (result === 'unavailable') {
        this.accountError.set('El acceso con Google no está disponible. Puedes continuar como invitado.');
      }
    } finally {
      this.signingIn.set(false);
    }
  }

  async signOut(): Promise<void> {
    if (this.signingOut() || this.saving()) return;
    this.signingOut.set(true);
    try {
      await this.firebaseAuth.signOut();
      this.notify('Sesión cerrada.', 'success');
    } catch (error) {
      this.notify(`No se pudo cerrar la sesión. ${readableError(error)}`, 'error');
    } finally {
      this.signingOut.set(false);
    }
  }

  retryAccountLoad(): void {
    const state = this.firebaseAuth.state();
    if (state.kind === 'authenticated') void this.loadAccount(state.user);
  }

  continueAsGuest(): void {
    const state = this.authentication();
    if (state.kind === 'authenticated' || state.kind === 'loading' || this.signingIn()) return;
    try {
      const loaded = loadMortgages(localStorage);
      this.showMortgages(loaded.mortgages);
      this.contractedMortgageId.set(loaded.mortgages.find((mortgage) => mortgage.contractedTracking)?.id ?? null);
      this.guestAccess.set(true);
      this.accountError.set('');
      if (loaded.notice) this.notify(loaded.notice);
      this.refreshCharts();
    } catch (error) {
      this.accountError.set(`No se pudieron cargar las ofertas locales. ${readableError(error)}`);
    }
  }

  notify(message: string, kind: 'success' | 'error' | 'info' = 'info'): void {
    clearTimeout(this.notificationTimer);
    this.notificationKind.set(kind);
    this.status.set(message);
    this.notificationTimer = setTimeout(() => this.status.set(''), 2500);
  }

  setView(view: ViewName): void {
    void this.router.navigateByUrl(`/${view}`);
  }

  toggleSidebar(): void {
    this.sidebarCollapsed.update((collapsed) => !collapsed);
  }

  openContractedMortgage(mortgage: Mortgage): void {
    if (!mortgage.contractedTracking) return;
    this.contractedMortgageId.set(mortgage.id);
    this.setView('contracted');
  }

  contractedMonthLabel(month: number): string {
    const firstPaymentDate = this.contractedDetail()?.mortgage.contractedTracking?.firstPaymentDate;
    if (!firstPaymentDate) return `Mes ${month}`;
    const [year, monthOfYear] = firstPaymentDate.split('-').map(Number);
    return new Intl.DateTimeFormat('es-ES', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, monthOfYear - 1 + month - 1, 1)));
  }

  contractedDetailRow(month: number) {
    return this.contractedDetail()?.result.rows.find((row) => row.month === month) ?? null;
  }

  contractedRecurringAt(month: number): Amortization[] {
    const detail = this.contractedDetail();
    return (
      detail?.scenario.amortizations.filter(
        (item) =>
          item.active &&
          item.type === 'recurring' &&
          month >= item.month &&
          month <= (item.endMonth ?? Infinity) &&
          item.frequencyMonths !== undefined &&
          item.frequencyMonths > 0 &&
          (month - item.month) % item.frequencyMonths === 0,
      ) ?? []
    );
  }

  contractedOccurrence(amortizationId: string, month: number) {
    return this.contractedDetail()?.mortgage.contractedTracking?.verifiedAmortizations.find(
      (item) => item.amortizationId === amortizationId && item.month === month,
    );
  }

  contractedForecast(month: number, amortizationId: string): number {
    return (
      this.contractedDetailRow(month)?.amortizationEvents.find(
        (event) => event.id === amortizationId,
      )?.amount ?? 0
    );
  }

  openContractedDetails(month: number): void {
    this.contractedDialog.set({ kind: 'details', month });
  }

  openContractedAmortization(month: number): void {
    this.dialogError.set('');
    this.contractedAmortizationDraft = {
      name: '',
      amount: 1000,
      reductionType: 'payment',
    };
    this.contractedDialog.set({ kind: 'add', month });
  }

  openContractedVerification(month: number, amortizationId: string): void {
    const forecast = this.contractedForecast(month, amortizationId);
    if (forecast <= 0) {
      this.notify('No hay una amortización prevista para verificar en este mes.', 'error');
      return;
    }
    this.contractedVerificationAmount = forecast;
    this.dialogError.set('');
    this.contractedDialog.set({ kind: 'verify', month, amortizationId });
  }

  closeContractedDialog(): void {
    this.contractedDialog.set(null);
  }

  saveContractedDialog(): void {
    this.dialogError.set('');
    const dialog = this.contractedDialog();
    if (!dialog || dialog.kind === 'details') return;
    const detail = this.contractedDetail();
    if (!detail) {
      this.dialogError.set('Selecciona una hipoteca contratada para continuar.');
      return;
    }
    if (dialog.kind === 'add') {
      this.saveContractedAmortization(detail.mortgage, detail.scenario, dialog.month);
    } else {
      this.saveContractedVerification(
            detail.mortgage,
            detail.scenario,
            dialog.month,
            dialog.amortizationId,
      );
    }
  }

  openNewMortgage(): void {
    this.clearEditorErrors();
    this.draft = emptyMortgage();
    this.selectedScenarioId.set(this.draft.scenarios[0].id);
    this.editingId.set(null);
    this.setView('mortgages');
    this.refreshCharts();
  }

  editMortgage(mortgage: Mortgage, scenarioId?: string): void {
    this.clearEditorErrors();
    this.draft = structuredClone(mortgage);
    this.selectedScenarioId.set(
      this.draft.scenarios.find((scenario) => scenario.id === scenarioId)?.id ??
        this.draft.scenarios[0]?.id ??
        '',
    );
    this.editingId.set(mortgage.id);
    this.setView('mortgages');
    this.refreshCharts();
  }

  saveMortgage(): void | Promise<void> {
    this.saveError.set('');
    const original = this.mortgages().find((mortgage) => mortgage.id === this.draft.id);
    if (original?.contractedTracking && this.contractTermsChanged(original, this.draft)) {
      this.saveError.set(
        'No se pueden modificar las condiciones de una hipoteca contratada. Duplica la oferta para crear una variante.',
      );
      return;
    }
    const error = validateMortgage(this.draft);
    if (error) {
      this.saveError.set(error);
      return;
    }
    const saved = {
      ...structuredClone(this.draft),
      name: this.draft.name.trim(),
      bank: this.draft.bank.trim(),
      updatedAt: new Date().toISOString(),
    };
    if (!saved.startDate) delete saved.startDate;
    const exists = this.mortgages().some((mortgage) => mortgage.id === saved.id);
    return this.commitChanges(
      { kind: 'upsert', mortgage: saved },
      exists
        ? this.mortgages().map((mortgage) => (mortgage.id === saved.id ? saved : mortgage))
        : [saved, ...this.mortgages()],
      'Oferta guardada.',
      () => {
        if (this.draft.id !== saved.id) return;
        this.editingId.set(saved.id);
        // Keep edits made while Firestore was confirming the write.
        if (!this.activeAccountUid) this.draft = structuredClone(saved);
      },
    );
  }

  private saveContractedAmortization(
    mortgage: Mortgage,
    scenario: Scenario,
    month: number,
  ): void {
    const amount = Math.round(this.contractedAmortizationDraft.amount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      this.dialogError.set('El importe de la amortización debe ser mayor que 0.');
      return;
    }
    const amortization: Amortization = {
      id: createId(),
      name: this.contractedAmortizationDraft.name.trim() || `Amortización del mes ${month}`,
      active: true,
      type: 'single',
      reductionType: this.contractedAmortizationDraft.reductionType,
      amount,
      month,
    };
    const updated: Mortgage = {
      ...mortgage,
      scenarios: mortgage.scenarios.map((item) =>
        item.id === scenario.id
          ? { ...item, amortizations: [...item.amortizations, amortization] }
          : item,
      ),
      updatedAt: new Date().toISOString(),
    };
    this.persistContractedMortgage(updated, 'Amortización añadida al calendario.');
  }

  private saveContractedVerification(
    mortgage: Mortgage,
    scenario: Scenario,
    month: number,
    amortizationId: string,
  ): void {
    const amount = Math.round(this.contractedVerificationAmount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      this.dialogError.set('El importe real debe ser mayor que 0.');
      return;
    }
    const amortization = scenario.amortizations.find((item) => item.id === amortizationId);
    if (!amortization || amortization.type !== 'recurring') {
      this.dialogError.set('La amortización periódica ya no está disponible.');
      return;
    }
    const withoutOccurrence: Scenario = {
      ...scenario,
      amortizations: scenario.amortizations.map((item) =>
        item.id === amortizationId ? { ...item, active: false } : item,
      ),
    };
    const available = calculateContractedMortgage(mortgage, withoutOccurrence).rows.find(
      (row) => row.month === month,
    )?.remainingCapital;
    if (available === undefined || Math.round(amount * 100) > Math.round(available * 100)) {
      this.dialogError.set('El importe real supera el capital disponible para amortizar ese mes.');
      return;
    }

    const tracking = mortgage.contractedTracking!;
    const contractedTracking = verifyAmortizationOccurrence(
      tracking,
      amortizationId,
      month,
      amount,
    );
    const updated: Mortgage = {
      ...mortgage,
      contractedTracking,
      updatedAt: new Date().toISOString(),
    };
    const hasPendingLaterOccurrence = contractedTracking.verifiedAmortizations.some(
      (item) => item.month > month && item.status === 'pending',
    );
    this.persistContractedMortgage(
      updated,
      hasPendingLaterOccurrence
        ? 'Amortización verificada. Las verificaciones posteriores quedan pendientes de reconfirmación.'
        : 'Amortización verificada.',
    );
  }

  private persistContractedMortgage(mortgage: Mortgage, message: string): void {
    const error = validateMortgage(mortgage);
    if (error) {
      this.dialogError.set(error);
      return;
    }
    const dialog = this.contractedDialog();
    this.commitChanges(
      { kind: 'upsert', mortgage },
      this.mortgages().map((item) => (item.id === mortgage.id ? mortgage : item)),
      message,
      () => {
        if (this.draft.id === mortgage.id) this.draft = structuredClone(mortgage);
        if (this.contractedDialog() === dialog) this.closeContractedDialog();
      },
    );
  }

  private contractTermsChanged(original: Mortgage, updated: Mortgage): boolean {
    const previousTracking = original.contractedTracking;
    const currentTracking = updated.contractedTracking;
    if (!previousTracking) return false;
    if (!currentTracking) return true;
    return (
      original.amount !== updated.amount ||
      original.years !== updated.years ||
      original.rateType !== updated.rateType ||
      original.interestRate !== updated.interestRate ||
      JSON.stringify(original.cancellationFees) !== JSON.stringify(updated.cancellationFees) ||
      previousTracking.scenarioId !== currentTracking.scenarioId ||
      previousTracking.signingDate !== currentTracking.signingDate ||
      previousTracking.firstPaymentDate !== currentTracking.firstPaymentDate
    );
  }

  activeScenario(): Scenario | null {
    return (
      this.draft.scenarios.find((scenario) => scenario.id === this.selectedScenarioId()) ??
      this.draft.scenarios[0] ??
      null
    );
  }

  portfolioMortgages(): Mortgage[] {
    return this.editingId()
      ? this.mortgages().map((mortgage) =>
          mortgage.id === this.editingId() ? this.draft : mortgage,
        )
      : [this.draft, ...this.mortgages()];
  }

  selectPortfolioScenario(mortgage: Mortgage, scenarioId: string): void {
    if (mortgage.id === this.draft.id) {
      this.selectedScenarioId.set(scenarioId);
    } else {
      this.editMortgage(mortgage, scenarioId);
    }
  }

  createScenario(): void {
    const scenario: Scenario = {
      id: createId(),
      name: `Escenario ${this.draft.scenarios.length + 1}`,
      bonuses: [],
      amortizations: [],
      mode: 'reduceInstallment',
    };
    this.draft.scenarios = [...this.draft.scenarios, scenario];
    this.selectedScenarioId.set(scenario.id);
  }

  duplicateScenario(): void {
    const selected = this.activeScenario();
    if (!selected) return;
    const copy: Scenario = {
      ...structuredClone(selected),
      id: createId(),
      name: `${selected.name} (copia)`,
      bonuses: selected.bonuses.map((bonus) => ({ ...structuredClone(bonus), id: createId() })),
      amortizations: selected.amortizations.map((item) => ({
        ...structuredClone(item),
        id: createId(),
      })),
    };
    this.draft.scenarios = [...this.draft.scenarios, copy];
    this.selectedScenarioId.set(copy.id);
  }

  duplicateMortgage(mortgage: Mortgage): void {
    const scenarioIds = new Map(mortgage.scenarios.map((scenario) => [scenario.id, createId()]));
    const copy: Mortgage = {
      ...structuredClone(mortgage),
      id: createId(),
      name: `${mortgage.name} (copia)`,
      scenarios: mortgage.scenarios.map((scenario) => ({
        ...structuredClone(scenario),
        id: scenarioIds.get(scenario.id)!,
        bonuses: scenario.bonuses.map((bonus) => ({ ...structuredClone(bonus), id: createId() })),
        amortizations: scenario.amortizations.map((item) => ({
          ...structuredClone(item),
          id: createId(),
        })),
      })),
    };
    delete copy.contractedTracking;
    this.draft = copy;
    this.selectedScenarioId.set(
      scenarioIds.get(mortgage.contractedTracking?.scenarioId ?? '') ??
        copy.scenarios[0]?.id ??
        '',
    );
    this.editingId.set(null);
    this.setView('mortgages');
    this.clearEditorErrors();
    this.notify('Copia independiente creada. Guarda la oferta para conservarla.');
    this.refreshCharts();
  }

  renameScenario(): void {
    this.scenarioError.set('');
    const selected = this.activeScenario();
    if (!selected) return;
    const name = prompt('Nombre del escenario', selected.name);
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) {
      this.scenarioError.set('El nombre del escenario no puede estar vacío.');
      return;
    }
    this.draft.scenarios = this.draft.scenarios.map((scenario) =>
      scenario.id === selected.id ? { ...scenario, name: trimmed } : scenario,
    );
  }

  deleteScenario(): void {
    this.scenarioError.set('');
    const selected = this.activeScenario();
    if (!selected) return;
    if (this.draft.contractedTracking?.scenarioId === selected.id) {
      this.scenarioError.set('No se puede eliminar el escenario contratado.');
      return;
    }
    if (this.draft.scenarios.length <= 1) {
      this.scenarioError.set('La hipoteca debe tener al menos un escenario.');
      return;
    }
    if (!confirm(`¿Eliminar el escenario “${selected.name}”?`)) return;
    this.draft.scenarios = this.draft.scenarios.filter((scenario) => scenario.id !== selected.id);
    this.selectedScenarioId.set(this.draft.scenarios[0].id);
  }

  deleteMortgage(mortgage: Mortgage): void {
    if (!confirm(`¿Eliminar la oferta “${mortgage.name}”?`)) return;
    this.commitChanges(
      { kind: 'delete', mortgageId: mortgage.id },
      this.mortgages().filter((item) => item.id !== mortgage.id),
      'Oferta eliminada.',
      () => {
        if (this.editingId() === mortgage.id) this.resetEditor();
      },
    );
  }

  toggleComparison(mortgageId: string, scenarioId: string, checked: boolean): void {
    const id = scenarioKey(mortgageId, scenarioId);
    this.selectedIds.update((ids) =>
      checked ? [...new Set([...ids, id])] : ids.filter((item) => item !== id),
    );
    this.refreshCharts();
  }

  isSelected(mortgageId: string, scenarioId: string): boolean {
    return this.selectedIds().includes(scenarioKey(mortgageId, scenarioId));
  }

  selectedVariantCount(mortgage: Mortgage): number {
    return mortgage.scenarios
      .slice(1)
      .filter((scenario) => this.isSelected(mortgage.id, scenario.id)).length;
  }

  savedScenarioResult(mortgageId: string, scenarioId: string): ScenarioResult | undefined {
    return this.mortgageResults().find(
      (item) => item.mortgage.id === mortgageId && item.scenario.id === scenarioId,
    );
  }

  currency(value: number): string {
    return currencyFormatter.format(value);
  }

  selectedLowest(key: ResultKey): ScenarioResult | null {
    return (
      [...this.selectedResults()]
        .filter((item) => !this.hasUnpaidBalance(item))
        .sort((left, right) => left.result[key] - right.result[key])[0] ?? null
    );
  }

  hasUnpaidBalance(item: ScenarioResult): boolean {
    return Math.round(item.result.remainingCapital * 100) > 1;
  }

  markerColor(mortgageId: string, scenarioId: string): string {
    const key = scenarioKey(mortgageId, scenarioId);
    const selectedIndex = this.selectedIds().indexOf(key);
    const mortgageIndex = this.mortgageResults().findIndex(
      (item) => scenarioKey(item.mortgage.id, item.scenario.id) === key,
    );
    return chartColors[(selectedIndex >= 0 ? selectedIndex : mortgageIndex) % chartColors.length];
  }

  amortizationColor(scenario: Scenario, id: string): string {
    const index = scenario.amortizations.findIndex((item) => item.id === id);
    return amortizationColors[(index < 0 ? 0 : index) % amortizationColors.length];
  }

  rateTypeLabel(type: Mortgage['rateType']): string {
    return type === 'fixed' ? 'Fija' : 'Variable';
  }

  relativeCost(item: ScenarioResult): number {
    return relativeCostPer100(item.mortgage, item.result);
  }

  resultLabel(item: ScenarioResult | null | undefined): string {
    return item ? `${item.mortgage.name} · ${item.scenario.name}` : 'Selecciona ofertas';
  }

  exportData(): void {
    this.downloadMortgageFile(this.mortgages(), 'hipoteca-escenarios.json');
    this.notify('Escenarios exportados en JSON.', 'success');
  }

  downloadImportTemplate(): void {
    const example: Mortgage = {
      id: 'oferta-1',
      name: 'Oferta de ejemplo',
      bank: 'Banco de ejemplo',
      amount: 180000,
      years: 25,
      interestRate: 3.1,
      rateType: 'fixed',
      cancellationFees: { partial: [], total: [] },
      scenarios: [{
        id: 'escenario-1',
        name: 'Base',
        bonuses: [],
        amortizations: [],
        mode: 'reduceInstallment',
      }],
      updatedAt: new Date().toISOString(),
    };
    this.downloadMortgageFile([example], 'plantilla-importacion-hipotecas.json');
    this.notify('Plantilla de importación descargada.', 'success');
  }

  private downloadMortgageFile(mortgages: Mortgage[], filename: string): void {
    const blob = new Blob([serializeMortgages(mortgages)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  async importData(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const transition = this.accountTransition;
    try {
      const result = parseMortgageFile(await file.text());
      if (transition !== this.accountTransition) return;
      if (!result.ok) {
        this.notify(`No se pudo importar. ${result.error}`, 'error');
        return;
      }
      const currentMortgages = this.mortgages();
      const importedMortgages = result.value;
      if (
        currentMortgages.length > 0 &&
        !window.confirm(
          `Importar sustituirá tus ${currentMortgages.length} ofertas actuales. ¿Continuar?`,
        )
      ) {
        this.notify('Importación cancelada.');
        return;
      }
      const updatedAt = new Date().toISOString();
      const mortgages = this.activeAccountUid
        ? importedMortgages.map((mortgage) => ({ ...mortgage, updatedAt }))
        : importedMortgages;
      await this.commitChanges(
        { kind: 'replace', previous: currentMortgages },
        mortgages,
        'Importación completada.',
        () => this.resetEditor(),
      );
    } catch (error) {
      this.notify(`No se pudo leer el archivo seleccionado. ${readableError(error)}`, 'error');
    } finally {
      input.value = '';
    }
  }

  trackScenarioResult(_index: number, item: ScenarioResult): string {
    return scenarioKey(item.mortgage.id, item.scenario.id);
  }

  private viewFromUrl(): ViewName {
    const segment = this.router.url.split('?')[0].split('/').filter(Boolean)[0];
    return segment === 'mortgages' || segment === 'comparison' || segment === 'contracted'
      ? segment
      : 'dashboard';
  }

  private lowest(key: ResultKey): ScenarioResult | null {
    return (
      [...this.mortgageResults()]
        .filter((item) => !this.hasUnpaidBalance(item))
        .sort((left, right) => left.result[key] - right.result[key])[0] ?? null
    );
  }

  private async loadAccount(user: FirebaseUserSummary): Promise<void> {
    const transition = ++this.accountTransition;
    this.activeAccountUid = user.uid;
    this.accountReady.set(false);
    this.guestAccess.set(false);
    this.saving.set(false);
    this.accountError.set('');
    this.resetWorkspace();
    try {
      clearMortgageStorage(localStorage, true);
      const account = await this.repository.list(user.uid);
      if (!this.isCurrentAccount(user.uid, transition)) return;
      this.showMortgages(account);
      this.contractedMortgageId.set(account.find((mortgage) => mortgage.contractedTracking)?.id ?? null);
      this.accountReady.set(true);
      this.refreshCharts();
    } catch (error) {
      if (this.isCurrentAccount(user.uid, transition)) {
        this.accountError.set(`No se pudieron cargar las ofertas de tu cuenta. ${readableError(error)}`);
      }
    }
  }

  private isCurrentAccount(uid: string, transition: number): boolean {
    const state = this.authentication();
    return transition === this.accountTransition &&
      state.kind === 'authenticated' && state.user.uid === uid;
  }

  private clearEditorErrors(): void {
    this.saveError.set('');
    this.scenarioError.set('');
  }

  private resetEditor(): void {
    this.draft = emptyMortgage();
    this.editingId.set(null);
    this.selectedScenarioId.set(this.draft.scenarios[0].id);
    this.clearEditorErrors();
  }

  private resetWorkspace(): void {
    this.resetEditor();
    this.mortgages.set([]);
    this.selectedIds.set([]);
    this.selectedScenarioId.set('');
    this.contractedMortgageId.set(null);
    this.closeContractedDialog();
    this.refreshCharts();
  }

  private showMortgages(mortgages: Mortgage[]): void {
    this.mortgages.set(mortgages);
    const available = new Set(
      mortgages.flatMap((mortgage) =>
        mortgage.scenarios.map((scenario) => scenarioKey(mortgage.id, scenario.id)),
      ),
    );
    this.selectedIds.update((ids) => {
      const retained = ids.filter((id) => available.has(id));
      return retained.length
        ? retained
        : mortgages
            .slice(0, 2)
            .flatMap((mortgage) =>
              mortgage.scenarios
                .slice(0, 1)
                .map((scenario) => scenarioKey(mortgage.id, scenario.id)),
            );
    });
    if (
      !mortgages.some((mortgage) =>
        mortgage.scenarios.some((scenario) => scenario.id === this.selectedScenarioId()),
      )
    ) {
      this.selectedScenarioId.set(mortgages[0]?.scenarios[0]?.id ?? '');
    }
  }

  private commitChanges(
    mutation: MortgageMutation,
    mortgages: Mortgage[],
    message: string,
    onSaved: () => void,
  ): void | Promise<void> {
    if (!this.workspaceReady() || this.saving() || this.signingOut()) {
      this.notify('Espera a que termine la operación en curso.', 'error');
      return;
    }
    const complete = () => {
      if (mutation.kind === 'replace') {
        this.selectedIds.set([]);
        this.showMortgages(mortgages);
        this.contractedMortgageId.set(mortgages.find((mortgage) => mortgage.contractedTracking)?.id ?? null);
      } else if (mutation.kind === 'delete') {
        this.showMortgages(mortgages);
        if (this.contractedMortgageId() === mutation.mortgageId) this.contractedMortgageId.set(null);
      } else {
        this.mortgages.set(mortgages);
      }
      onSaved();
      this.notify(message, 'success');
      this.refreshCharts();
    };
    if (this.activeAccountUid) {
      return this.commitAccountChange(this.activeAccountUid, mutation, mortgages, complete);
    }
    try {
      localStorage.setItem(STORAGE_KEY, serializeMortgages(mortgages));
    } catch (error) {
      this.notify(`No se pudo guardar en este dispositivo. ${readableError(error)}`, 'error');
      return;
    }
    complete();
  }

  private async commitAccountChange(
    uid: string,
    mutation: MortgageMutation,
    mortgages: Mortgage[],
    complete: () => void,
  ): Promise<void> {
    const transition = this.accountTransition;
    this.saving.set(true);
    try {
      if (mutation.kind === 'upsert') await this.repository.save(uid, mutation.mortgage);
      else if (mutation.kind === 'delete') await this.repository.delete(uid, mutation.mortgageId);
      else await this.repository.replace(uid, mortgages, mutation.previous.map(({ id }) => id));
      if (this.isCurrentAccount(uid, transition)) complete();
    } catch (error) {
      if (this.isCurrentAccount(uid, transition)) {
        this.notify(`No se pudo guardar el cambio en tu cuenta. ${readableError(error)}`, 'error');
      }
    } finally {
      if (this.isCurrentAccount(uid, transition)) this.saving.set(false);
    }
  }

  private refreshCharts(): void {
    requestAnimationFrame(() => this.renderCharts());
  }

  private renderCharts(): void {
    const rows = this.selectedResults();
    const labels = comparisonMonthLabels(rows);
    const lineDashes = [[], [8, 4], [3, 3], [8, 3, 2, 3]];
    const lineMarkers = ['circle', 'rect', 'triangle', 'rectRot'] as const;
    const lineData = rows.map((item, index) => ({
      label: `${item.mortgage.name} · ${item.scenario.name}`,
      data: item.result.rows.map((row) => row.remainingCapital),
      borderColor: chartColors[index % chartColors.length],
      backgroundColor: chartColors[index % chartColors.length],
      borderWidth: 2,
      borderDash: lineDashes[index % lineDashes.length],
      pointRadius: 0,
      pointStyle: lineMarkers[index % lineMarkers.length],
      tension: 0.24,
    }));
    const lineOptions = {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: {
        legend: {
          position: 'bottom' as const,
          labels: { usePointStyle: true, pointStyleWidth: 12, padding: 12 },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          title: { display: true, text: 'Mes' },
          ticks: { maxTicksLimit: 10, maxRotation: 0 },
        },
        y: {
          beginAtZero: true,
          ticks: {
            callback: (value: string | number) =>
              new Intl.NumberFormat('es-ES', {
                notation: 'compact',
                maximumFractionDigits: 1,
              }).format(Number(value)),
          },
        },
      },
    };
    if (this.overviewCanvas) {
      this.overviewChart?.destroy();
      this.overviewChart = new Chart(this.overviewCanvas.nativeElement, {
        type: 'line',
        data: { labels, datasets: lineData },
        options: lineOptions,
      });
    }
    if (this.comparisonCanvas) {
      this.comparisonChart?.destroy();
      this.comparisonChart = new Chart(this.comparisonCanvas.nativeElement, {
        type: 'line',
        data: { labels, datasets: lineData },
        options: lineOptions,
      });
    }
    if (this.costCanvas) {
      this.costChart?.destroy();
      this.costChart = new Chart(this.costCanvas.nativeElement, {
        type: 'bar',
        data: {
          labels: ['Coste total', 'Intereses', 'Bonificaciones', 'Comisiones por amortización'],
          datasets: rows.map((item, index) => ({
            label: `${item.mortgage.name} · ${item.scenario.name}`,
            data: [
              item.result.totalCost,
              item.result.totalInterest,
              item.result.bonusCost,
              item.result.amortizationFees,
            ],
            backgroundColor: chartColors[index % chartColors.length],
            borderRadius: 3,
          })),
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 7 } } },
          scales: {
            x: { grid: { display: false } },
            y: {
              beginAtZero: true,
              ticks: {
                callback: (value) =>
                  new Intl.NumberFormat('es-ES', { notation: 'compact' }).format(Number(value)),
              },
            },
          },
        },
      });
    }
  }
}
