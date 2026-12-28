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
  type FirebaseAuthState,
  type FirebaseUserSummary,
} from '../../core/auth/firebase-auth';
import {
  FirebaseMortgageSyncService,
  reconcileGuestOffers,
} from '../../data-access/firebase/firebase-mortgage-sync';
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

interface AccountReconciliation {
  uid: string;
  guest: Mortgage[];
  account: Mortgage[];
  merged: Mortgage[];
  transfer: Mortgage[];
}

type CloudMutation =
  | { kind: 'upsert'; mortgage: Mortgage }
  | { kind: 'delete'; mortgageId: string }
  | { kind: 'replace'; previous: Mortgage[]; updatedAt: string };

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

  private readonly initialLoad = loadMortgages(localStorage);
  readonly mortgages = signal(this.initialLoad.mortgages);
  readonly activeView = signal<ViewName>('dashboard');
  readonly sidebarCollapsed = signal(false);
  readonly selectedIds = signal(
    this.mortgages()
      .slice(0, 2)
      .flatMap((mortgage) =>
        mortgage.scenarios.slice(0, 1).map((scenario) => scenarioKey(mortgage.id, scenario.id)),
      ),
  );
  readonly selectedScenarioId = signal(this.mortgages()[0]?.scenarios[0]?.id ?? '');
  readonly contractedMortgageId = signal(
    this.mortgages().find((mortgage) => mortgage.contractedTracking)?.id ?? null,
  );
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
  readonly status = signal(
    this.initialLoad.notice ?? 'Tus datos se guardan automáticamente en este dispositivo.',
  );
  readonly reconciliation = signal<AccountReconciliation | null>(null);
  readonly accountSyncActive = signal(false);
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
  private deferredAccountUid: string | null = null;
  private accountTransition = 0;
  private previousAuthKind: FirebaseAuthState['kind'] | null = null;

  get authentication() {
    return this.firebaseAuth.state;
  }

  get cloudStatus() {
    return this.cloudSync.status;
  }

  get accountEmail(): string | null {
    const state = this.firebaseAuth.state();
    return state.kind === 'authenticated' ? state.user.email : null;
  }

  constructor(
    private readonly router: Router,
    private readonly firebaseAuth: FirebaseAuthService,
    private readonly cloudSync: FirebaseMortgageSyncService,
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
      const previousState = this.previousAuthKind;
      this.previousAuthKind = state.kind;
      if (state.kind === 'authenticated') {
        void this.connectAccount(state.user);
      } else if (state.kind === 'guest') {
        this.accountTransition += 1;
        this.activeAccountUid = null;
        this.accountSyncActive.set(false);
        this.reconciliation.set(null);
        this.cloudSync.stop();
        if (previousState === 'authenticated' || previousState === 'loading') {
          this.loadGuestData();
        }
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
    this.cloudSync.stop();
  }

  async signInWithGoogle(): Promise<void> {
    const result = await this.firebaseAuth.signInWithGoogle();
    if (result === 'unavailable') {
      this.status.set('La sincronización no está configurada; puedes seguir como invitado.');
    } else if (result === 'cancelled' || result === 'error') {
      const state = this.firebaseAuth.state();
      this.status.set(
        state.kind === 'cancelled' || state.kind === 'error'
          ? state.message
          : 'No se inició sesión.',
      );
    }
  }

  async signOut(): Promise<void> {
    this.accountTransition += 1;
    this.cloudSync.stop();
    this.activeAccountUid = null;
    this.accountSyncActive.set(false);
    this.reconciliation.set(null);
    this.deferredAccountUid = null;
    this.showMortgages([]);
    this.draft = emptyMortgage();
    this.editingId.set(null);
    this.contractedMortgageId.set(null);
    this.contractedDialog.set(null);
    this.refreshCharts();
    let cleanupError: unknown;
    try {
      clearMortgageStorage(localStorage, true);
    } catch (error) {
      cleanupError = error;
    }
    await this.firebaseAuth.signOut();
    this.status.set(
      cleanupError
        ? `No se pudieron eliminar los datos locales. ${readableError(cleanupError)}`
        : this.authentication().kind === 'guest'
          ? 'Sesión cerrada. Se han eliminado los datos locales de hipotecas.'
          : 'No se pudo cerrar la sesión. Inténtalo de nuevo.',
    );
  }

  retryAccountSync(): void {
    const state = this.firebaseAuth.state();
    if (state.kind !== 'authenticated') return;
    this.deferredAccountUid = null;
    void this.connectAccount(state.user, true);
  }

  confirmAccountTransfer(): void {
    const reconciliation = this.reconciliation();
    if (!reconciliation) return;
    this.reconciliation.set(null);
    this.activateAccount(reconciliation.uid, reconciliation.merged, reconciliation.transfer);
  }

  deferAccountTransfer(): void {
    const reconciliation = this.reconciliation();
    if (!reconciliation) return;
    this.deferredAccountUid = reconciliation.uid;
    this.reconciliation.set(null);
    this.status.set('La conciliación se aplazó. Tus ofertas invitadas no se han modificado.');
  }

  discardGuestOffers(): void {
    const reconciliation = this.reconciliation();
    if (!reconciliation) return;
    try {
      clearMortgageStorage(localStorage);
    } catch (error) {
      this.status.set(`No se pudieron descartar las ofertas de invitado. ${readableError(error)}`);
      return;
    }
    this.draft = emptyMortgage();
    this.editingId.set(null);
    this.contractedMortgageId.set(null);
    this.contractedDialog.set(null);
    this.activateAccount(reconciliation.uid, reconciliation.account, []);
    this.refreshCharts();
    if (this.accountSyncActive()) {
      this.status.set('Ofertas de invitado descartadas. Se muestran solo los datos de tu cuenta.');
    }
  }

  cancelAccountTransfer(): void {
    this.accountTransition += 1;
    this.reconciliation.set(null);
    this.status.set('Inicio cancelado. Sigues como invitado y tus ofertas locales se conservan.');
    void this.firebaseAuth.signOut();
  }

  continueAsGuest(): void {
    if (this.authentication().kind === 'authenticated') {
      this.cancelAccountTransfer();
      return;
    }
    this.status.set('Modo invitado: tus ofertas se guardan en este dispositivo.');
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
      this.status.set('No hay una amortización prevista para verificar en este mes.');
      return;
    }
    this.contractedVerificationAmount = forecast;
    this.contractedDialog.set({ kind: 'verify', month, amortizationId });
  }

  closeContractedDialog(): void {
    this.contractedDialog.set(null);
  }

  saveContractedDialog(): void {
    const dialog = this.contractedDialog();
    if (!dialog || dialog.kind === 'details') return;
    const detail = this.contractedDetail();
    if (!detail) {
      this.status.set('Selecciona una hipoteca contratada para continuar.');
      return;
    }
    const saved =
      dialog.kind === 'add'
        ? this.saveContractedAmortization(detail.mortgage, detail.scenario, dialog.month)
        : this.saveContractedVerification(
            detail.mortgage,
            detail.scenario,
            dialog.month,
            dialog.amortizationId,
          );
    if (saved) this.closeContractedDialog();
  }

  openNewMortgage(): void {
    this.draft = emptyMortgage();
    this.selectedScenarioId.set(this.draft.scenarios[0].id);
    this.editingId.set(null);
    this.setView('mortgages');
    this.refreshCharts();
  }

  editMortgage(mortgage: Mortgage, scenarioId?: string): void {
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

  saveMortgage(): void {
    const original = this.mortgages().find((mortgage) => mortgage.id === this.draft.id);
    if (original?.contractedTracking && this.contractTermsChanged(original, this.draft)) {
      this.status.set(
        'No se pueden modificar las condiciones de una hipoteca contratada. Duplica la oferta para crear una variante.',
      );
      return;
    }
    const error = validateMortgage(this.draft);
    if (error) {
      this.status.set(error);
      return;
    }
    const saved = {
      ...this.draft,
      name: this.draft.name.trim(),
      bank: this.draft.bank.trim(),
      updatedAt: new Date().toISOString(),
    };
    const exists = this.mortgages().some((mortgage) => mortgage.id === saved.id);
    this.mortgages.set(
      exists
        ? this.mortgages().map((mortgage) => (mortgage.id === saved.id ? saved : mortgage))
        : [saved, ...this.mortgages()],
    );
    this.draft = structuredClone(saved);
    this.editingId.set(saved.id);
    this.status.set('Oferta guardada.');
    this.commitChanges({ kind: 'upsert', mortgage: saved });
  }

  private saveContractedAmortization(
    mortgage: Mortgage,
    scenario: Scenario,
    month: number,
  ): boolean {
    const amount = Math.round(this.contractedAmortizationDraft.amount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      this.status.set('El importe de la amortización debe ser mayor que 0.');
      return false;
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
    return this.persistContractedMortgage(updated, 'Amortización añadida al calendario.');
  }

  private saveContractedVerification(
    mortgage: Mortgage,
    scenario: Scenario,
    month: number,
    amortizationId: string,
  ): boolean {
    const amount = Math.round(this.contractedVerificationAmount * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      this.status.set('El importe real debe ser mayor que 0.');
      return false;
    }
    const amortization = scenario.amortizations.find((item) => item.id === amortizationId);
    if (!amortization || amortization.type !== 'recurring') {
      this.status.set('La amortización periódica ya no está disponible.');
      return false;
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
      this.status.set('El importe real supera el capital disponible para amortizar ese mes.');
      return false;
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
    return this.persistContractedMortgage(
      updated,
      hasPendingLaterOccurrence
        ? 'Amortización verificada. Las verificaciones posteriores quedan pendientes de reconfirmación.'
        : 'Amortización verificada.',
    );
  }

  private persistContractedMortgage(mortgage: Mortgage, message: string): boolean {
    const error = validateMortgage(mortgage);
    if (error) {
      this.status.set(error);
      return false;
    }
    this.mortgages.update((items) =>
      items.map((item) => (item.id === mortgage.id ? mortgage : item)),
    );
    if (this.draft.id === mortgage.id) this.draft = structuredClone(mortgage);
    this.status.set(message);
    this.commitChanges({ kind: 'upsert', mortgage });
    return true;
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
    this.status.set('Copia independiente creada. Guarda la oferta para conservarla.');
    this.refreshCharts();
  }

  renameScenario(): void {
    const selected = this.activeScenario();
    if (!selected) return;
    const name = prompt('Nombre del escenario', selected.name);
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) {
      this.status.set('El nombre del escenario no puede estar vacío.');
      return;
    }
    this.draft.scenarios = this.draft.scenarios.map((scenario) =>
      scenario.id === selected.id ? { ...scenario, name: trimmed } : scenario,
    );
  }

  deleteScenario(): void {
    const selected = this.activeScenario();
    if (!selected) return;
    if (this.draft.contractedTracking?.scenarioId === selected.id) {
      this.status.set('No se puede eliminar el escenario contratado.');
      return;
    }
    if (this.draft.scenarios.length <= 1) {
      this.status.set('La hipoteca debe tener al menos un escenario.');
      return;
    }
    if (!confirm(`¿Eliminar el escenario “${selected.name}”?`)) return;
    this.draft.scenarios = this.draft.scenarios.filter((scenario) => scenario.id !== selected.id);
    this.selectedScenarioId.set(this.draft.scenarios[0].id);
  }

  deleteMortgage(mortgage: Mortgage): void {
    if (!confirm(`¿Eliminar la oferta “${mortgage.name}”?`)) return;
    this.mortgages.set(this.mortgages().filter((item) => item.id !== mortgage.id));
    const removedKeys = new Set(
      mortgage.scenarios.map((scenario) => scenarioKey(mortgage.id, scenario.id)),
    );
    this.selectedIds.update((ids) => ids.filter((id) => !removedKeys.has(id)));
    if (this.editingId() === mortgage.id) {
      this.editingId.set(null);
      this.draft = emptyMortgage();
      this.selectedScenarioId.set(this.draft.scenarios[0].id);
    }
    this.status.set('Oferta eliminada.');
    this.commitChanges({ kind: 'delete', mortgageId: mortgage.id });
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
    const blob = new Blob([serializeMortgages(this.mortgages())], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'hipoteca-escenarios.json';
    link.click();
    URL.revokeObjectURL(url);
    this.status.set('Escenarios exportados en JSON.');
  }

  async importData(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const result = parseMortgageFile(await file.text());
      if (!result.ok) {
        this.status.set(`No se pudo importar. ${result.error}`);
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
        this.status.set('Importación cancelada.');
        return;
      }
      const updatedAt = new Date().toISOString();
      const mortgages = this.activeAccountUid
        ? importedMortgages.map((mortgage) => ({ ...mortgage, updatedAt }))
        : importedMortgages;
      this.mortgages.set(mortgages);
      this.selectedIds.set(
        mortgages
          .slice(0, 2)
          .flatMap((mortgage) =>
            mortgage.scenarios.slice(0, 1).map((scenario) => scenarioKey(mortgage.id, scenario.id)),
          ),
      );
      this.editingId.set(null);
      this.draft = emptyMortgage();
      this.selectedScenarioId.set(this.draft.scenarios[0].id);
      this.status.set('Importación completada.');
      this.commitChanges({ kind: 'replace', previous: currentMortgages, updatedAt });
    } catch {
      this.status.set('No se pudo leer el archivo seleccionado.');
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

  private async connectAccount(user: FirebaseUserSummary, force = false): Promise<void> {
    if (this.activeAccountUid === user.uid && this.accountSyncActive()) return;
    if (!force && this.deferredAccountUid === user.uid) return;
    if (this.activeAccountUid !== user.uid) {
      this.cloudSync.stop();
      this.activeAccountUid = null;
      this.accountSyncActive.set(false);
    }
    const transition = ++this.accountTransition;
    const guest = loadMortgages(localStorage).mortgages;
    try {
      const account = await this.cloudSync.previewAccount(user.uid);
      if (transition !== this.accountTransition) return;
      if (guest.length > 0) {
        const merge = reconcileGuestOffers(
          guest,
          account,
          this.cloudSync.pendingOperations(user.uid),
        );
        this.mortgages.set(guest);
        this.reconciliation.set({
          uid: user.uid,
          guest,
          account,
          merged: merge.merged,
          transfer: merge.transfer,
        });
        this.status.set('Elige cómo combinar tus ofertas de invitado con la cuenta.');
        return;
      }
      this.activateAccount(user.uid, account, []);
    } catch (error) {
      if (transition !== this.accountTransition) return;
      let cached: Mortgage[] | null;
      try {
        cached = this.cloudSync.cachedView(user.uid);
      } catch (cacheError) {
        this.status.set(`No se pudo leer la caché de la cuenta. ${readableError(cacheError)}`);
        return;
      }
      if (cached && guest.length === 0) {
        this.activateAccount(user.uid, cached, []);
        this.status.set(
          `Se usa la caché local de la cuenta; la nube no está disponible. ${readableError(error)}`,
        );
      } else {
        this.status.set(
          `No se pudo consultar la cuenta. Tus ofertas de invitado siguen intactas. ${readableError(error)}`,
        );
      }
    }
  }

  private activateAccount(uid: string, mortgages: Mortgage[], transfer: Mortgage[]): void {
    try {
      this.cloudSync.activate(uid, mortgages, transfer, (updated) => this.showMortgages(updated));
    } catch (error) {
      this.activeAccountUid = null;
      this.accountSyncActive.set(false);
      this.status.set(
        `No se pudo activar la sincronización. Tus datos no se han enviado. ${readableError(error)}`,
      );
      return;
    }
    this.deferredAccountUid = null;
    this.activeAccountUid = uid;
    this.accountSyncActive.set(true);
    this.reconciliation.set(null);
    this.showMortgages(mortgages);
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

  private loadGuestData(): void {
    const loaded = loadMortgages(localStorage);
    this.showMortgages(loaded.mortgages);
    if (loaded.notice) this.status.set(loaded.notice);
  }

  private commitChanges(mutation?: CloudMutation): void {
    try {
      if (this.activeAccountUid) {
        if (!mutation) throw new Error('Falta el tipo de cambio de la cuenta.');
        if (mutation.kind === 'upsert') {
          this.cloudSync.recordUpsert(this.activeAccountUid, mutation.mortgage, this.mortgages());
        } else if (mutation.kind === 'delete') {
          this.cloudSync.recordDelete(
            this.activeAccountUid,
            mutation.mortgageId,
            new Date().toISOString(),
            this.mortgages(),
          );
        } else {
          const currentIds = new Set(this.mortgages().map((mortgage) => mortgage.id));
          const deletedIds = mutation.previous
            .filter((mortgage) => !currentIds.has(mortgage.id))
            .map((mortgage) => mortgage.id);
          this.cloudSync.recordReplacement(
            this.activeAccountUid,
            this.mortgages(),
            deletedIds,
            mutation.updatedAt,
          );
        }
      } else {
        localStorage.setItem(STORAGE_KEY, serializeMortgages(this.mortgages()));
      }
    } catch (error) {
      this.status.set(
        `No se pudo guardar en este dispositivo. Exporta los escenarios para conservarlos. ${readableError(error)}`,
      );
    }
    this.refreshCharts();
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
