import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { routes } from '../../app.routes';
import { Workspace, comparisonMonthLabels } from './workspace';
import { MortgageFormComponent } from '../mortgages/mortgage-form/mortgage-form';
import {
  calculateContractedMortgage,
  calculateMortgage,
  maxAmortizableAt,
} from '../../domain/mortgage/mortgage-calculator';
import type { Mortgage } from '../../domain/mortgage/mortgage.model';
import {
  STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  loadMortgages,
  parseMortgageFile,
} from '../../data-access/local-storage/mortgage-storage';
import { vi } from 'vitest';

type Fx = ReturnType<typeof TestBed.createComponent<Workspace>>;
function boot(seed?: Record<string, string>): { fx: Fx; c: Workspace } {
  localStorage.clear();
  for (const [k, v] of Object.entries(seed ?? {})) localStorage.setItem(k, v);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ imports: [Workspace], providers: [provideRouter(routes)] });
  const fx = TestBed.createComponent(Workspace);
  fx.componentInstance.continueAsGuest();
  return { fx, c: fx.componentInstance };
}
function save(c: Workspace, o: Partial<Mortgage> = {}): Mortgage | undefined {
  c.openNewMortgage();
  Object.assign(c.draft, { name: 'Oferta', bank: 'Banco', ...o });
  c.saveMortgage();
  return c.mortgages().find((m) => m.id === c.draft.id);
}
function form(c: Workspace) {
  const f = TestBed.createComponent(MortgageFormComponent);
  const comp = f.componentInstance;
  comp.draft = c.draft;
  comp.scenario = c.activeScenario()!;
  const msgs: string[] = [];
  comp.notify.subscribe((m) => msgs.push(m));
  return { comp, msgs: () => [...msgs, ...Object.values(comp.errors).filter(Boolean)] };
}
const num = (v: number) => { const i = document.createElement('input'); i.type = 'number'; i.value = String(v); return { currentTarget: i } as unknown as Event; };
const checkbox = (checked: boolean) => { const i = document.createElement('input'); i.type = 'checkbox'; i.checked = checked; return { currentTarget: i } as unknown as Event; };
const eurosFmt = (n: number) => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const obs = (m: string) => console.log('OBS>> ' + m);

describe('QA v2 · Validación desde la interfaz (F1, F2, F4)', () => {
  it('U01 tipo de interés vacío no se guarda y se avisa', () => { const { c } = boot(); save(c, { interestRate: null as unknown as number }); expect(c.mortgages().length).toBe(0); expect(c.saveError()).toContain('tipo de interés'); });
  it('U02 tipo de interés negativo no se guarda', () => { const { c } = boot(); save(c, { interestRate: -3 }); expect(c.mortgages().length).toBe(0); });
  it('U03 plazo 200 y 51 años no se guardan; 50 sí', () => { const { c } = boot(); save(c, { years: 200 }); save(c, { years: 51 }); expect(c.mortgages().length).toBe(0); save(c, { years: 50 }); expect(c.mortgages().length).toBe(1); });
  it('U04 guardado válido persiste en v3 con schemaVersion 3', () => { const { c } = boot(); save(c); const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)!); expect(raw.schemaVersion).toBe(3); expect(raw.mortgages[0].scenarios.length).toBe(1); expect(raw.mortgages[0].scenarios[0].name).toBe('Base'); });
  it('U05 bonificación con fin < inicio se rechaza con mensaje', () => { const { c } = boot(); save(c); c.editMortgage(c.mortgages()[0]); const { comp, msgs } = form(c); comp.bonusDraft = { name: 'Nómina', interestReduction: 0.5, annualCost: 0, startMonth: 50, endMonth: 10 }; comp.addBonus(); expect(comp.scenario.bonuses.length).toBe(0); expect(msgs().join()).toContain('no puede ser anterior'); });
  it('U06 bonificación válida se añade y limpia el borrador', () => { const { c } = boot(); save(c); c.editMortgage(c.mortgages()[0]); const { comp } = form(c); comp.bonusDraft = { name: 'Nómina', interestReduction: 0.5, annualCost: 100, startMonth: 1, endMonth: null }; comp.addBonus(); expect(comp.scenario.bonuses.length).toBe(1); expect(comp.bonusDraft.name).toBe(''); });
});

describe('QA v2 · Cancelación total y capital restante desde la interfaz', () => {
  const setup = () => { const { c, fx } = boot(); save(c, { amount: 150000, years: 25, interestRate: 3, cancellationFees: { partial: [{ fromMonth: 1, percent: 5 }], total: [{ fromMonth: 1, percent: 1 }] } }); c.editMortgage(c.mortgages()[0]); return { c, fx, ...form(c) }; };
  it('U07 amortizar más que el capital restante da error con el máximo exacto y no se guarda', () => { const { comp, msgs } = setup(); comp.amortizationDraft = { ...comp.amortizationDraft, month: 24, amount: comp.maxAmortizableAmount() + 0.01 }; comp.addAmortization(); expect(comp.scenario.amortizations.length).toBe(0); expect(msgs().join()).toContain('No puedes amortizar más de lo que queda por pagar'); expect(msgs().join().replace(/\s/g, '')).toContain(eurosFmt(comp.maxAmortizableAmount()).replace(/\s/g, '')); });
  it('U08 «Cancelar totalmente» rellena el importe exacto y se acepta como cancelación total', () => { const { comp } = setup(); comp.amortizationDraft.month = 24; comp.fillTotalCancellation(); expect(comp.amortizationDraft.amount).toBe(maxAmortizableAt(comp.draft, comp.scenario, 24) / 100); comp.addAmortization(); expect(comp.scenario.amortizations.length).toBe(1); const r = calculateMortgage(comp.draft, comp.scenario); expect(r.totalCancellationMonth).toBe(24); expect(r.remainingCapital).toBe(0); expect(r.amortizationFees).toBeCloseTo(Math.round(comp.amortizationDraft.amount) * 0.01, 0); });
  it('U09 «Cancelar totalmente» en mes ya cancelado avisa', () => { const { comp, msgs } = setup(); comp.amortizationDraft.month = 24; comp.fillTotalCancellation(); comp.addAmortization(); comp.amortizationDraft.month = 40; comp.fillTotalCancellation(); expect(msgs().join()).toContain('ya está cancelada'); });
  it('U10 amortización posterior a una cancelación total se rechaza', () => { const { comp, msgs } = setup(); comp.amortizationDraft.month = 24; comp.fillTotalCancellation(); comp.addAmortization(); comp.amortizationDraft = { ...comp.amortizationDraft, name: '', amount: 1000, month: 40 }; comp.addAmortization(); expect(comp.scenario.amortizations.length).toBe(1); expect(msgs().join()).toContain('ya está cancelada'); });
  it('U11 revalidación en cadena: amortización previa que invalida la posterior se rechaza', () => { const { comp, msgs } = setup(); comp.amortizationDraft.month = 100; comp.fillTotalCancellation(); comp.addAmortization(); comp.amortizationDraft = { ...comp.amortizationDraft, name: '', amount: 20000, month: 12 }; comp.addAmortization(); expect(comp.scenario.amortizations.length).toBe(1); expect(msgs().join()).toContain('Este cambio dejaría la amortización del mes 100 por encima del capital restante'); });
  it('U12 borrar una amortización mantiene el estado válido', () => { const { comp } = setup(); comp.amortizationDraft = { ...comp.amortizationDraft, amount: 5000, month: 10 }; comp.addAmortization(); comp.removeAmortization(comp.scenario.amortizations[0].id); expect(comp.scenario.amortizations.length).toBe(0); });
  it('U13 reactivar una amortización desactivada que ya no cabe se rechaza', () => { const { comp, msgs } = setup(); comp.amortizationDraft = { ...comp.amortizationDraft, amount: 20000, month: 12 }; comp.addAmortization(); const first = comp.scenario.amortizations[0].id; comp.setAmortizationActive(first, false); comp.amortizationDraft.month = 24; comp.fillTotalCancellation(); comp.addAmortization(); comp.setAmortizationActive(first, true); expect(comp.scenario.amortizations.find((a) => a.id === first)!.active).toBe(false); expect(msgs().join()).toContain('Este cambio dejaría'); });
  it('U14 ★ activar la cantidad mensual NO debe dejar una cancelación total posterior inválida (revalidación)', () => { const { comp, msgs } = setup(); comp.amortizationDraft.month = 100; comp.fillTotalCancellation(); comp.addAmortization(); comp.setMonthlyBudgetEnabled(checkbox(true)); const accepted = !!comp.scenario.monthlyBudget; if (accepted) obs('U14: el formulario aceptó activar la cantidad mensual aunque invalida la amortización del mes 100; mensajes: ' + JSON.stringify(msgs)); expect(accepted).toBe(false); });
  it('U15 ★ cambiar el importe de la cantidad mensual debe revalidar las amortizaciones', () => { const { comp } = setup(); comp.amortizationDraft.month = 100; comp.fillTotalCancellation(); comp.addAmortization(); comp.draft.scenarios[0].monthlyBudget = undefined; comp.scenario = comp.draft.scenarios[0]; comp.setMonthlyBudgetEnabled(checkbox(true)); comp.setMonthlyBudgetField('amount', num(5000)); expect(comp.scenario.monthlyBudget?.amount ?? 0).not.toBe(5000); });
  it('U16 red de seguridad: aunque se fuerce un estado inválido saltándose el formulario, guardar se bloquea', () => { const { c, comp } = setup(); comp.amortizationDraft.month = 100; comp.fillTotalCancellation(); comp.addAmortization(); c.saveMortgage(); const before = JSON.stringify(c.mortgages()[0]); c.draft.scenarios[0].monthlyBudget = { amount: 1000, startMonth: 1 }; c.saveMortgage(); expect(c.saveError()).toContain('supera el capital restante'); expect(JSON.stringify(c.mortgages()[0])).toBe(before); });
  it('U17 cantidad mensual con importe 0 no permite guardar', () => { const { c, comp } = setup(); comp.setMonthlyBudgetEnabled(checkbox(true)); comp.setMonthlyBudgetField('amount', num(0)); c.saveMortgage(); expect(c.saveError()).toContain('cantidad mensual'); });
  it('U18 editar la oferta (plazo menor) invalida amortización fuera de plazo y bloquea el guardado', () => { const { c, comp } = setup(); comp.amortizationDraft = { ...comp.amortizationDraft, amount: 5000, month: 200 }; comp.addAmortization(); c.saveMortgage(); const ok = c.mortgages()[0]; c.editMortgage(ok); c.draft.years = 10; c.saveMortgage(); expect(c.mortgages()[0].years).toBe(25); expect(c.status().length).toBeGreaterThan(0); });
  it('U19 editar el capital a la baja por debajo de una amortización la bloquea', () => { const { c, comp } = setup(); comp.amortizationDraft = { ...comp.amortizationDraft, amount: 20000, month: 12 }; comp.addAmortization(); c.saveMortgage(); c.editMortgage(c.mortgages()[0]); c.draft.amount = 15000; c.saveMortgage(); expect(c.mortgages()[0].amount).toBe(150000); expect(c.saveError()).toMatch(/supera|cancelada|restante/); });
  it('U20 tramo de comisiones solapado se rechaza desde el formulario', () => { const { comp, msgs } = setup(); comp.feeDraft = { type: 'partial', fromMonth: 10, toMonth: 20, percent: 1 }; comp.addFeeTier(); expect(msgs().join()).toContain('solapan'); });
  it('U21 «ejemplo Ley 5/2019» carga tramos editables con aviso de revisar el contrato', () => { const { comp, msgs } = setup(); comp.loadLegalExample(); expect(comp.draft.cancellationFees.partial.length).toBeGreaterThan(0); expect(msgs().join()).toContain('Revisa tu contrato'); });
});

describe('Resumen · Proyección de capital', () => {
  it('muestra el gráfico solo mientras hay escenarios seleccionados', () => {
    const { c, fx } = boot();
    const mortgage = save(c)!;
    c.activeView.set('dashboard');
    fx.detectChanges();
    const root: HTMLElement = fx.nativeElement;
    const chart = root.querySelector<HTMLElement>('app-chart-viewport.chart-frame')!;

    expect(chart.hidden).toBe(true);
    expect(chart.previousElementSibling?.textContent).toContain('Selecciona una oferta');

    c.toggleComparison(mortgage.id, mortgage.scenarios[0].id, true);
    fx.detectChanges();
    expect(chart.hidden).toBe(false);

    c.toggleComparison(mortgage.id, mortgage.scenarios[0].id, false);
    fx.detectChanges();
    expect(chart.hidden).toBe(true);
  });
});

describe('QA v2 · Escenarios', () => {
  const two = () => { const { c, fx } = boot(); save(c, { amount: 180000, years: 25, interestRate: 3.1 }); c.editMortgage(c.mortgages()[0]); return { c, fx }; };
  it('U22 duplicar crea copia independiente con ids nuevos y nombre «(copia)»', () => { const { c } = two(); const f = form(c); f.comp.bonusDraft = { name: 'N', interestReduction: 0.5, annualCost: 0, startMonth: 1, endMonth: null }; f.comp.addBonus(); c.duplicateScenario(); const [orig, copy] = c.draft.scenarios; expect(copy.name).toBe('Base (copia)'); expect(copy.id).not.toBe(orig.id); expect(copy.bonuses[0].id).not.toBe(orig.bonuses[0].id); copy.bonuses[0].interestReduction = 9; expect(orig.bonuses[0].interestReduction).toBe(0.5); });
  it('U23 no se puede eliminar el último escenario', () => { const { c } = two(); (globalThis as any).confirm = () => true; c.deleteScenario(); expect(c.draft.scenarios.length).toBe(1); expect(c.scenarioError()).toContain('al menos un escenario'); });
  it('U24 eliminar el escenario base promueve al siguiente', () => { const { c } = two(); (globalThis as any).confirm = () => true; c.createScenario(); const second = c.draft.scenarios[1].id; c.selectedScenarioId.set(c.draft.scenarios[0].id); c.deleteScenario(); expect(c.draft.scenarios[0].id).toBe(second); });
  it('U25 renombrar con nombre vacío se rechaza', () => { const { c } = two(); (globalThis as any).prompt = () => '   '; c.renameScenario(); expect(c.draft.scenarios[0].name).toBe('Base'); expect(c.scenarioError()).toContain('no puede estar vacío'); });
  it('U26 los cambios de importe/plazo/tipo afectan a todos los escenarios', () => { const { c } = two(); c.createScenario(); c.draft.interestRate = 2; c.saveMortgage(); const m = c.mortgages()[0]; const rs = m.scenarios.map((s) => calculateMortgage(m, s).firstPayment); expect(rs[0]).toBeCloseTo(rs[1], 6); });
});

describe('Seguimiento contratado · selección y protección de condiciones', () => {
  function markContracted(c: Workspace, scenarioId = c.activeScenario()!.id): void {
    const component = form(c).comp;
    component.ngOnChanges();
    component.contractScenarioIdDraft = scenarioId;
    component.contractDatesDraft = {
      signingDate: '2025-03-05',
      firstPaymentDate: '2025-04-01',
    };
    component.markScenarioAsContracted();
  }

  it('guarda y vuelve a cargar el escenario y las fechas reales del contrato', () => {
    const { c } = boot();
    save(c);
    c.editMortgage(c.mortgages()[0]);
    c.createScenario();
    const selected = c.activeScenario()!;
    markContracted(c, selected.id);

    c.saveMortgage();

    expect(c.mortgages()[0].contractedTracking).toEqual({
      scenarioId: selected.id,
      signingDate: '2025-03-05',
      firstPaymentDate: '2025-04-01',
      verifiedAmortizations: [],
    });
    expect(loadMortgages(localStorage).mortgages[0].contractedTracking).toEqual(
      c.mortgages()[0].contractedTracking,
    );
  });

  it('bloquea condiciones contractuales en la interfaz y también al guardar', () => {
    const { c, fx } = boot();
    const mortgage = save(c)!;
    markContracted(c);
    c.saveMortgage();
    c.editMortgage(c.mortgages()[0]);
    fx.detectChanges();

    const root = fx.nativeElement as HTMLElement;
    expect(c.draft.contractedTracking).toBeDefined();
    const formRoot = root.querySelector('app-mortgage-form') as HTMLElement;
    expect(formRoot.textContent).toContain('Escenario contratado');
    expect((root.querySelector('[name="amount"]') as HTMLInputElement).disabled).toBe(true);
    expect((root.querySelector('[name="years"]') as HTMLInputElement).disabled).toBe(true);
    expect((root.querySelector('[name="interestRate"]') as HTMLInputElement).disabled).toBe(true);
    expect((root.querySelector('[name="rateType"]') as HTMLSelectElement).disabled).toBe(true);
    expect((root.querySelector('[name="feeType"]') as HTMLSelectElement).disabled).toBe(true);

    c.draft.amount = mortgage.amount + 1000;
    c.saveMortgage();
    expect(c.mortgages()[0].amount).toBe(mortgage.amount);
    expect(c.saveError()).toContain('condiciones de una hipoteca contratada');
  });

  it('impide eliminar el escenario que define el seguimiento contratado', () => {
    const { c } = boot();
    save(c);
    c.editMortgage(c.mortgages()[0]);
    const contractedScenarioId = c.activeScenario()!.id;
    c.createScenario();
    markContracted(c, contractedScenarioId);
    c.saveMortgage();
    c.editMortgage(c.mortgages()[0], contractedScenarioId);

    c.deleteScenario();

    expect(c.draft.scenarios).toHaveLength(2);
    expect(c.draft.contractedTracking?.scenarioId).toBe(contractedScenarioId);
    expect(c.scenarioError()).toContain('No se puede eliminar');
  });

  it('duplica con identificadores nuevos, sin verificaciones, y deja la original intacta', () => {
    const { c } = boot();
    save(c);
    c.editMortgage(c.mortgages()[0]);
    const scenario = c.activeScenario()!;
    scenario.bonuses.push({
      id: 'bonus-original',
      name: 'Seguro',
      active: true,
      interestReduction: 0.1,
      annualCost: 120,
    });
    scenario.amortizations.push({
      id: 'amortization-original',
      name: 'Aportación anual',
      active: true,
      type: 'recurring',
      reductionType: 'payment',
      amount: 100,
      month: 1,
      frequencyMonths: 12,
    });
    markContracted(c);
    c.draft.contractedTracking!.verifiedAmortizations.push({
      amortizationId: 'amortization-original',
      month: 1,
      amount: 100,
      status: 'verified',
    });
    c.saveMortgage();

    const original = c.mortgages()[0];
    c.duplicateMortgage(original);
    const copy = c.draft;

    expect(copy.id).not.toBe(original.id);
    expect(copy.contractedTracking).toBeUndefined();
    expect(copy.scenarios[0].id).not.toBe(original.scenarios[0].id);
    expect(copy.scenarios[0].bonuses[0].id).not.toBe(original.scenarios[0].bonuses[0].id);
    expect(copy.scenarios[0].amortizations[0].id).not.toBe(
      original.scenarios[0].amortizations[0].id,
    );
    copy.amount = original.amount + 1000;
    c.saveMortgage();

    expect(c.mortgages().find((item) => item.id === original.id)?.amount).toBe(original.amount);
    expect(loadMortgages(localStorage).mortgages.find((item) => item.id === copy.id)?.amount).toBe(
      copy.amount,
    );
    expect(
      loadMortgages(localStorage).mortgages.find((item) => item.id === copy.id)?.contractedTracking,
    ).toBeUndefined();
  });
});

describe('Bonificaciones · intervalos y prorrateo', () => {
  it('edita varios intervalos con fechas reales y mantiene el coste total fuera de mensualidades', () => {
    const { c } = boot();
    save(c);
    c.editMortgage(c.mortgages()[0]);
    const component = form(c).comp;
    component.ngOnChanges();
    component.contractDatesDraft = {
      signingDate: '2025-03-05',
      firstPaymentDate: '2025-04-01',
    };
    component.contractScenarioIdDraft = c.activeScenario()!.id;
    component.markScenarioAsContracted();
    component.bonusDraft = {
      ...component.bonusDraft,
      name: 'Seguro',
      interestReduction: 0,
      annualCost: 120,
      startMonth: 2,
      endMonth: 3,
      prorateCost: false,
    };
    component.addBonusInterval();
    component.bonusIntervalsDraft[1] = { startMonth: 12, endMonth: 13 };
    component.addBonus();

    const bonus = component.scenario.bonuses[0];
    expect(bonus.intervals).toEqual([
      { startMonth: 2, endMonth: 3 },
      { startMonth: 12, endMonth: 13 },
    ]);
    expect(bonus.prorateCost).toBe(false);
    expect(component.bonusIntervalLabel(bonus)).toContain('2025');
    expect(component.bonusIntervalLabel(bonus)).toContain('2026');
    expect(component.monthLabel(1)).toContain('2025');
    expect(component.monthLabel(12)).toContain('2026');
    const result = calculateMortgage(component.draft, component.scenario);
    expect(result.rows[1].bonusCost).toBe(0);
    expect(result.rows[3].bonusCost).toBe(0);
    expect(result.totalOnlyBonusCost).toBe(40);
    expect(result.annualPercentageRate).toBeCloseTo(
      calculateMortgage(component.draft, {
        ...component.scenario,
        bonuses: [],
      }).annualPercentageRate,
      8,
    );

    component.editBonus(bonus.id);
    component.bonusDraft.annualCost = 240;
    component.bonusIntervalsDraft[0].endMonth = 2;
    component.addBonus();
    expect(component.scenario.bonuses).toHaveLength(1);
    expect(component.scenario.bonuses[0].id).toBe(bonus.id);
    expect(component.scenario.bonuses[0].annualCost).toBe(240);
    expect(component.scenario.bonuses[0].intervals?.[0]).toEqual({
      startMonth: 2,
      endMonth: 2,
    });
  });
});

describe('Vista contratada · calendario y acciones mensuales', () => {
  function trackedMortgage(c: Workspace, withVerifiedOccurrences = false): Mortgage {
    const mortgage = save(c, { years: 1 })!;
    c.editMortgage(mortgage);
    const scenario = c.activeScenario()!;
    scenario.amortizations.push({
      id: 'yearly-extra',
      name: 'Aportación periódica',
      active: true,
      type: 'recurring',
      reductionType: 'payment',
      amount: 500,
      month: 1,
      frequencyMonths: 1,
    });
    const component = form(c).comp;
    component.ngOnChanges();
    component.contractScenarioIdDraft = scenario.id;
    component.contractDatesDraft = {
      signingDate: '2025-03-05',
      firstPaymentDate: '2025-04-01',
    };
    component.markScenarioAsContracted();
    if (withVerifiedOccurrences) {
      c.draft.contractedTracking!.verifiedAmortizations = [
        { amortizationId: 'yearly-extra', month: 1, amount: 500, status: 'verified' },
        { amortizationId: 'yearly-extra', month: 2, amount: 500, status: 'verified' },
      ];
    }
    c.saveMortgage();
    return c.mortgages().find((item) => item.id === mortgage.id)!;
  }

  it('muestra la tabla simplificada y abre el detalle completo del mes', () => {
    const { c, fx } = boot();
    const mortgage = trackedMortgage(c);
    c.contractedMortgageId.set(mortgage.id);
    c.activeView.set('contracted');
    fx.detectChanges();

    const calendar = (fx.nativeElement as HTMLElement).querySelector(
      '.contracted-calendar',
    ) as HTMLElement;
    const headers = Array.from(calendar.querySelectorAll('thead th')).map(
      (header) => header.textContent?.trim(),
    );
    expect(headers).not.toContain('% intereses');
    expect(headers).not.toContain('% capital');
    expect(headers).not.toContain('Comisiones');
    expect(headers).toContain('Acciones');

    c.openContractedDetails(1);
    fx.detectChanges();
    expect((fx.nativeElement as HTMLElement).querySelector('.contracted-detail-list')?.textContent)
      .toContain('Comisiones');
    expect((fx.nativeElement as HTMLElement).querySelector('.contracted-detail-list')?.textContent)
      .toContain('Aportación periódica');
  });

  it('añade una amortización mensual validada y la guarda en almacenamiento local', () => {
    const { c } = boot();
    const mortgage = trackedMortgage(c);
    c.contractedMortgageId.set(mortgage.id);
    c.openContractedAmortization(3);
    c.contractedAmortizationDraft.amount = 0;
    c.saveContractedDialog();
    expect(c.dialogError()).toContain('mayor que 0');
    expect(c.contractedDialog()?.kind).toBe('add');

    c.contractedAmortizationDraft.amount = 750;
    c.saveContractedDialog();

    const saved = loadMortgages(localStorage).mortgages[0];
    expect(saved.scenarios[0].amortizations).toContainEqual(
      expect.objectContaining({ amount: 750, month: 3, type: 'single' }),
    );
    expect(c.contractedDialog()).toBeNull();
  });

  it('prefill verification, records actual amount, and leaves later checks pending', () => {
    const { c, fx } = boot();
    const mortgage = trackedMortgage(c, true);
    c.contractedMortgageId.set(mortgage.id);
    c.openContractedVerification(1, 'yearly-extra');
    expect(c.contractedVerificationAmount).toBe(500);
    c.contractedVerificationAmount = 0;
    c.saveContractedDialog();
    expect(c.dialogError()).toContain('mayor que 0');

    c.contractedVerificationAmount = 450;
    c.saveContractedDialog();

    const updated = c.mortgages()[0];
    const occurrences = updated.contractedTracking?.verifiedAmortizations ?? [];
    expect(occurrences.find((item) => item.month === 1)).toEqual({
      amortizationId: 'yearly-extra',
      month: 1,
      amount: 450,
      status: 'verified',
    });
    expect(occurrences.find((item) => item.month === 2)).toEqual({
      amortizationId: 'yearly-extra',
      month: 2,
      amount: 500,
      status: 'pending',
    });
    expect(
      calculateContractedMortgage(updated, updated.scenarios[0]).rows[0].extraPayment,
    ).toBe(450);
    c.activeView.set('contracted');
    fx.detectChanges();
    expect((fx.nativeElement as HTMLElement).textContent).toContain('Pendiente de reconfirmar');
  });
});

describe('Navegación lateral · acceso e iconos accesibles', () => {
  it('navega a seguimiento y conserva nombres accesibles al colapsar y expandir', async () => {
    const { c, fx } = boot();
    fx.detectChanges();
    const root = fx.nativeElement as HTMLElement;
    const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('.main-nav a'));
    expect(links).toHaveLength(4);
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Resumen',
      'Mis ofertas',
      'Seguimiento contratado',
      'Comparador',
    ]);
    expect(
      Array.from(root.querySelectorAll('.main-nav .nav-symbol')).map((icon) => icon.textContent?.trim()),
    ).toEqual(['dashboard', 'edit_note', 'calendar_month', 'compare_arrows']);

    const toggle = root.querySelector('.sidebar-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    c.toggleSidebar();
    fx.detectChanges();
    expect(root.querySelector('.app-frame')?.classList.contains('sidebar-collapsed')).toBe(true);
    expect(toggle.getAttribute('aria-label')).toBe('Expandir barra lateral');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Resumen',
      'Mis ofertas',
      'Seguimiento contratado',
      'Comparador',
    ]);

    c.toggleSidebar();
    c.setView('contracted');
    await fx.whenStable();
    fx.detectChanges();
    expect(c.sidebarCollapsed()).toBe(false);
    expect(c.activeView()).toBe('contracted');
  });

  it('sitúa las acciones de datos en la barra lateral y permite abrirlas en móvil', () => {
    const { fx } = boot();
    fx.detectChanges();
    const root = fx.nativeElement as HTMLElement;
    const actions = root.querySelector('.sidebar-data-actions')!;
    expect(actions.querySelector('[aria-label="Exportar JSON"]')).not.toBeNull();
    expect(actions.querySelector('[aria-label="Importar escenarios JSON"]')).not.toBeNull();
    expect(actions.querySelector('[aria-label="Plantilla de importación"]')).not.toBeNull();
    expect(root.querySelector('.topbar [aria-label="Exportar JSON"]')).toBeNull();
    expect(root.querySelector('.topbar [aria-label="Importar escenarios JSON"]')).toBeNull();
    const toggle = root.querySelector<HTMLButtonElement>('.sidebar-data-toggle')!;
    toggle.click();
    fx.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(actions.classList.contains('data-open')).toBe(true);
  });

  it('descarga una plantilla válida sin incluir ni modificar ofertas guardadas', async () => {
    const { c, fx } = boot();
    save(c, { name: 'Oferta privada' });
    const before = JSON.stringify(c.mortgages());
    let captured: Blob | undefined;
    const createUrl = vi.fn((blob: Blob) => { captured = blob; return 'blob:template'; });
    vi.stubGlobal('URL', Object.assign(class extends URL {}, {
      createObjectURL: createUrl,
      revokeObjectURL: vi.fn(),
    }));
    let filename = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      filename = this.download;
    });
    try {
      fx.detectChanges();
      (fx.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>('[aria-label="Plantilla de importación"]')!.click();
      expect(createUrl).toHaveBeenCalledOnce();
      expect(filename).toBe('plantilla-importacion-hipotecas.json');
      const text = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(captured!);
      });
      expect(parseMortgageFile(text).ok).toBe(true);
      expect(JSON.parse(text).mortgages[0].name).toBe('Oferta de ejemplo');
      expect(text).not.toContain('Oferta privada');
      expect(JSON.stringify(c.mortgages())).toBe(before);
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('QA v2 · Comparación', () => {
  it('U27 escenarios de la misma hipoteca: comparable y diferencias frente al base exactas', () => { const { c } = boot(); save(c, { amount: 200000, years: 25, interestRate: 3 }); c.editMortgage(c.mortgages()[0]); c.createScenario(); const f = form(c); f.comp.amortizationDraft = { ...f.comp.amortizationDraft, amount: 20000, month: 12 }; f.comp.addAmortization(); c.saveMortgage(); const m = c.mortgages()[0]; c.selectedIds.set(m.scenarios.map((s) => JSON.stringify([m.id, s.id]))); expect(c.comparable()).toBe(true); const d = c.comparisonDifferences()!; const base = calculateMortgage(m, m.scenarios[0]), alt = calculateMortgage(m, m.scenarios[1]); expect(d[1].totalCostSavings).toBeCloseTo(base.totalCost - alt.totalCost, 1); expect(d[1].interestSavings).toBeCloseTo(base.totalInterest - alt.totalInterest, 1); expect(d[0].totalCostSavings).toBe(0); });
  it('U28 distinto capital: no comparable y el mejor «por 100 €» (B) difiere del menor coste total (A)', () => { const { c } = boot(); const a = save(c, { name: 'A', amount: 100000, years: 25, interestRate: 5 })!; const b = save(c, { name: 'B', amount: 200000, years: 25, interestRate: 1 })!; c.selectedIds.set([JSON.stringify([a.id, a.scenarios[0].id]), JSON.stringify([b.id, b.scenarios[0].id])]); expect(c.comparable()).toBe(false); expect(c.selectedLowest('totalCost')!.mortgage.name).toBe('A'); expect(c.lowestRelativeCost()!.mortgage.name).toBe('B'); });
  it('U29 etiquetas del gráfico = serie más larga (10 años vs 30 años)', () => { const { c } = boot(); const a = save(c, { name: 'Corta', years: 10 })!; const b = save(c, { name: 'Larga', years: 30 })!; const rs = [a, b].map((m) => ({ result: calculateMortgage(m, m.scenarios[0]) })); expect(comparisonMonthLabels(rs).length).toBe(360); expect(comparisonMonthLabels([...rs].reverse()).length).toBe(360); });
  it('U30 eliminar una oferta quita sus escenarios de la selección y conserva el resto', () => { const { c } = boot(); (globalThis as any).confirm = () => true; const a = save(c, { name: 'A' })!; const b = save(c, { name: 'B' })!; c.selectedIds.set([JSON.stringify([a.id, a.scenarios[0].id]), JSON.stringify([b.id, b.scenarios[0].id])]); c.deleteMortgage(a); expect(c.selectedIds()).toEqual([JSON.stringify([b.id, b.scenarios[0].id])]); });
  it('U31 DOM: aviso de comparabilidad visible solo cuando difieren capital o plazo, y columna TAE', () => { const { c, fx } = boot(); const a = save(c, { name: 'A', amount: 100000, interestRate: 5 })!; const b = save(c, { name: 'B', amount: 200000, interestRate: 1 })!; c.activeView.set('comparison'); c.selectedIds.set([JSON.stringify([a.id, a.scenarios[0].id]), JSON.stringify([b.id, b.scenarios[0].id])]); fx.detectChanges(); const t = (fx.nativeElement as HTMLElement).textContent ?? ''; expect(t).toContain('por cada 100 € prestados'); expect(t).toContain('TAE aprox.'); c.selectedIds.set([JSON.stringify([a.id, a.scenarios[0].id])]); fx.detectChanges(); expect(((fx.nativeElement as HTMLElement).textContent ?? '')).not.toContain('Fíjate en el coste por cada 100'); });
  it('U32 DOM: etiqueta «Amortizar cuesta más de lo que ahorra» con ahorro negativo', () => { const { c, fx } = boot(); const m = save(c, { name: 'N', amount: 100000, years: 10, interestRate: 0.5, cancellationFees: { partial: [{ fromMonth: 1, percent: 3 }], total: [] } })!; c.editMortgage(m); const f = form(c); f.comp.amortizationDraft = { ...f.comp.amortizationDraft, amount: 20000, month: 90 }; f.comp.addAmortization(); c.saveMortgage(); const s = c.mortgages()[0]; expect(calculateMortgage(s, s.scenarios[0]).amortizationSavings).toBeLessThan(0); c.activeView.set('comparison'); c.selectedIds.set([JSON.stringify([s.id, s.scenarios[0].id])]); fx.detectChanges(); expect((fx.nativeElement as HTMLElement).textContent).toContain('Amortizar cuesta más de lo que ahorra'); });
  it('U33 Dashboard: «mejor oferta» usa todas las ofertas aunque no estén seleccionadas (observación)', () => { const { c } = boot(); const a = save(c, { name: 'Cara', interestRate: 5 })!; save(c, { name: 'Barata', interestRate: 1 }); c.selectedIds.set([JSON.stringify([a.id, a.scenarios[0].id])]); expect(c.cheapest()!.mortgage.name).toBe('Barata'); expect(c.selectedLowest('totalCost')!.mortgage.name).toBe('Cara'); });
});

describe('QA v2 · Persistencia, migración e importación en la interfaz', () => {
  const v1 = (extra: object = {}) => JSON.stringify({ mortgages: [{ id: 'old', name: 'Antigua', bank: 'B', amount: 120000, years: 20, interestRate: 2.5, rateType: 'fixed', bonuses: [{ id: 'b', name: 'N', active: true, interestReduction: 0.3, annualCost: 100 }], amortizations: [{ id: 'a', type: 'single', amount: 5000, month: 10 }], updatedAt: '2025-01-01T00:00:00.000Z', ...extra }] });
  it('U34 arranque con datos v1: migra, avisa y conserva copia de seguridad', () => { const { c } = boot({ [LEGACY_STORAGE_KEY]: v1() }); expect(c.mortgages().length).toBe(1); expect(c.mortgages()[0].scenarios[0].name).toBe('Base'); expect(c.status()).toContain('Se migró 1 oferta'); expect(localStorage.getItem('hipoteca-comparador-v1-backup')).toBe(v1()); expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBe(v1()); });
  it('U35 arranque con 1 oferta corrupta de 3 (v2): carga 2, avisa y guarda copia', () => { const mk = (id: string, bad = false) => ({ id, name: 'O' + id, bank: 'B', amount: bad ? 'abc' : 150000, years: 25, interestRate: 3, rateType: 'fixed', cancellationFees: { partial: [], total: [] }, scenarios: [{ id: 's' + id, name: 'Base', bonuses: [], amortizations: [], mode: 'reduceInstallment' }], updatedAt: 'x' }); const raw = JSON.stringify({ schemaVersion: 2, mortgages: [mk('1'), mk('2', true), mk('3')] }); const { c } = boot({ [STORAGE_KEY]: raw }); expect(c.mortgages().length).toBe(2); expect(c.status()).toContain('2 de 3'); const keys = Object.keys(localStorage).filter((k) => k.includes('-backup-')); expect(keys.length).toBe(1); expect(localStorage.getItem(keys[0])).toBe(raw); });
  it('U36 exportar → importar desde la interfaz conserva todo (escenarios, comisiones, cantidad mensual)', async () => { const { c } = boot(); save(c, { name: 'Completa', cancellationFees: { partial: [{ fromMonth: 1, toMonth: 60, percent: 1 }], total: [{ fromMonth: 1, percent: 0.5 }] } }); c.editMortgage(c.mortgages()[0]); c.createScenario(); const f = form(c); f.comp.setMonthlyBudgetEnabled(checkbox(true)); c.saveMortgage(); const before = JSON.parse(JSON.stringify(c.mortgages())); let captured: Blob | null = null; (URL as any).createObjectURL = (b: Blob) => { captured = b; return 'blob:x'; }; (URL as any).revokeObjectURL = () => {}; c.exportData(); expect(captured).not.toBeNull(); const text = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(captured!); }); expect(JSON.parse(text).schemaVersion).toBe(3); const input = document.createElement('input'); Object.defineProperty(input, 'files', { value: [new File([text], 'x.json')] }); const c2 = boot().c; await c2.importData({ target: input } as unknown as Event); expect(c2.status()).toBe('Importación completada.'); expect(JSON.parse(JSON.stringify(c2.mortgages()))).toEqual(before); });
  it('U37 importar oferta inválida (plazo 200) se rechaza y no pierde los datos actuales', async () => { const { c } = boot(); save(c, { name: 'Actual' }); const bad = JSON.stringify({ schemaVersion: 2, mortgages: [{ ...c.mortgages()[0], id: 'zz', years: 200 }] }); const input = document.createElement('input'); Object.defineProperty(input, 'files', { value: [new File([bad], 'x.json')] }); await c.importData({ target: input } as unknown as Event); expect(c.status()).toContain('No se pudo importar'); expect(c.mortgages().length).toBe(1); expect(c.mortgages()[0].name).toBe('Actual'); });
  it('U38 importar un archivo válido pide confirmación y sustituye las ofertas al aceptar', async () => { const { c } = boot(); save(c, { name: 'Actual 1' }); save(c, { name: 'Actual 2' }); const file = JSON.stringify({ schemaVersion: 2, mortgages: [{ ...c.mortgages()[0], id: 'nuevo', name: 'Importada' }] }); const input = document.createElement('input'); Object.defineProperty(input, 'files', { value: [new File([file], 'x.json')] }); const confirmImport = vi.fn(() => true); vi.stubGlobal('confirm', confirmImport); await c.importData({ target: input } as unknown as Event); expect(confirmImport).toHaveBeenCalledWith('Importar sustituirá tus 2 ofertas actuales. ¿Continuar?'); expect(c.mortgages().length).toBe(1); expect(c.mortgages()[0].name).toBe('Importada'); expect(input.value).toBe(''); vi.unstubAllGlobals(); });
});

describe('QA v3 · Verificación de los fixes H1, H2 y H3', () => {
  const setup = () => { const { c, fx } = boot(); save(c, { amount: 150000, years: 25, interestRate: 3 }); c.editMortgage(c.mortgages()[0]); return { c, fx, ...form(c) }; };
  it('V01 H2: activar la cantidad mensual que invalida una cancelación total se rechaza y desmarca el checkbox', () => { const { comp, msgs } = setup(); comp.amortizationDraft.month = 100; comp.fillTotalCancellation(); comp.addAmortization(); const ev = checkbox(true); comp.setMonthlyBudgetEnabled(ev); expect(comp.scenario.monthlyBudget).toBeUndefined(); expect((ev.currentTarget as HTMLInputElement).checked).toBe(false); expect(msgs().join()).toContain('Este cambio dejaría la amortización del mes 100 por encima del capital restante'); });
  it('V02 H2: subir el importe de la cantidad mensual hasta invalidar se rechaza y el input recupera el valor', () => { const { comp, msgs } = setup(); comp.setMonthlyBudgetEnabled(checkbox(true)); comp.amortizationDraft.month = 100; comp.fillTotalCancellation(); comp.addAmortization(); expect(comp.scenario.amortizations.length).toBe(1); const ev = num(5000); comp.setMonthlyBudgetField('amount', ev); expect(comp.scenario.monthlyBudget!.amount).toBe(1000); expect((ev.currentTarget as HTMLInputElement).value).toBe('1000'); expect(msgs().join()).toContain('Este cambio dejaría'); });
  it('V03 H2: el mensaje incluye el máximo exacto del capital restante', () => { const { comp, msgs } = setup(); comp.amortizationDraft.month = 100; comp.fillTotalCancellation(); comp.addAmortization(); comp.setMonthlyBudgetEnabled(checkbox(true)); expect(msgs().join()).toMatch(/máximo [\d.]+,\d{2}/); });
  it('V04 H2: edición intermedia (vaciar y reescribir el importe) sigue funcionando sin rechazos', () => { const { comp, msgs } = setup(); comp.setMonthlyBudgetEnabled(checkbox(true)); comp.setMonthlyBudgetField('amount', num(0)); expect(comp.scenario.monthlyBudget!.amount).toBe(0); comp.setMonthlyBudgetField('amount', num(800)); expect(comp.scenario.monthlyBudget!.amount).toBe(800); expect(msgs().length).toBe(0); });
  it('V05 H2: activar/desactivar la cantidad mensual sin amortizaciones puntuales no molesta', () => { const { comp, msgs } = setup(); comp.setMonthlyBudgetEnabled(checkbox(true)); expect(comp.scenario.monthlyBudget).toBeDefined(); comp.setMonthlyBudgetEnabled(checkbox(false)); expect(comp.scenario.monthlyBudget).toBeUndefined(); expect(msgs().length).toBe(0); });
  it('V06 H2: cambio de modo válido se aplica', () => { const { comp } = setup(); const sel = document.createElement('select'); for (const v of ['reduceInstallment', 'reduceTerm']) { const o = document.createElement('option'); o.value = v; sel.appendChild(o); } sel.value = 'reduceTerm'; comp.setAmortizationMode({ currentTarget: sel } as unknown as Event); expect(comp.scenario.mode).toBe('reduceTerm'); });
  it('V07 H2: desactivar la cantidad mensual nunca invalida (el saldo solo sube)', () => { const { comp, msgs } = setup(); comp.setMonthlyBudgetEnabled(checkbox(true)); comp.amortizationDraft.month = 100; comp.fillTotalCancellation(); comp.addAmortization(); comp.setMonthlyBudgetEnabled(checkbox(false)); expect(comp.scenario.monthlyBudget).toBeUndefined(); expect(msgs().filter((m) => m.includes('Este cambio')).length).toBe(0); });
  it('V08 H1: hasUnpaidBalance marca saldo > 0,01 € y no marca ≤ 0,01 €', () => { const { c } = boot(); expect(c.hasUnpaidBalance({ result: { remainingCapital: 100 } } as never)).toBe(true); expect(c.hasUnpaidBalance({ result: { remainingCapital: 0.01 } } as never)).toBe(false); expect(c.hasUnpaidBalance({ result: { remainingCapital: 0 } } as never)).toBe(false); });
  it('V09 H1: 1 € amortizado con bonificación temporal liquida el préstamo y no resulta más barato que A', () => { const { c } = boot(); const m = save(c, { amount: 180000, years: 25, interestRate: 4 })!; c.editMortgage(m); const f = form(c); f.comp.bonusDraft = { name: 'N', interestReduction: 1.5, annualCost: 0, startMonth: 1, endMonth: 36 }; f.comp.addBonus(); c.duplicateScenario(); f.comp.scenario = c.activeScenario()!; f.comp.amortizationDraft = { ...f.comp.amortizationDraft, amount: 1, month: 12 }; f.comp.addAmortization(); c.saveMortgage(); const s = c.mortgages()[0]; const [a, b] = s.scenarios.map((x) => calculateMortgage(s, x)); expect(b.remainingCapital).toBe(0); expect(b.rows[36].payment).toBeGreaterThan(b.rows[35].payment); expect(b.totalCost).toBeLessThanOrEqual(a.totalCost); expect(a.totalCost - b.totalCost).toBeLessThan(5); });
  const v1 = (name: string, amortizations: object[], extra: object = {}) => JSON.stringify({ mortgages: [{ id: 'old', name, bank: 'B', amount: 50000, years: 10, interestRate: 3, rateType: 'fixed', bonuses: [], amortizations, updatedAt: '2025-01-01T00:00:00.000Z', ...extra }] });
  it('V10 H3: v1 con amortización > saldo se migra, se ajusta al capital restante y se avisa', () => { const { c } = boot({ [LEGACY_STORAGE_KEY]: v1('Antigua', [{ id: 'a', type: 'single', amount: 999999, month: 6 }]) }); expect(c.mortgages().length).toBe(1); const m = c.mortgages()[0]; const s = m.scenarios[0]; const without = { ...s, amortizations: [] }; expect(s.amortizations[0].amount).toBeCloseTo(maxAmortizableAt(m, without, 6) / 100, 2); const r = calculateMortgage(m, s); expect(r.totalCancellationMonth).toBe(6); expect(r.remainingCapital).toBe(0); expect(c.status()).toContain('Se ajustó la amortización'); expect(c.status()).toContain('Antigua'); expect(c.status()).toContain('copia de seguridad'); });
  it('V11 H3: amortización posterior a la cancelación se desactiva y la oferta se conserva', () => { const { c } = boot({ [LEGACY_STORAGE_KEY]: v1('Antigua', [{ id: 'a', type: 'single', amount: 999999, month: 6 }, { id: 'b', type: 'single', amount: 1000, month: 20 }]) }); expect(c.mortgages().length).toBe(1); const am = c.mortgages()[0].scenarios[0].amortizations; expect(am.find((x) => x.id === 'b')!.active).toBe(false); expect(c.status()).toContain('Se desactivó la amortización'); });
  it('V12 H3: amortización fuera de plazo se desactiva', () => { const { c } = boot({ [LEGACY_STORAGE_KEY]: v1('Antigua', [{ id: 'a', type: 'single', amount: 1000, month: 500 }]) }); expect(c.mortgages().length).toBe(1); expect(c.mortgages()[0].scenarios[0].amortizations[0].active).toBe(false); });
  it('V13 H3: oferta v1 con plazo 200 años se descarta y se nombra en el aviso', () => { const { c } = boot({ [LEGACY_STORAGE_KEY]: v1('Absurda', [], { years: 200 }) }); expect(c.mortgages().length).toBe(0); expect(c.status()).toContain('Se descartó 1 oferta'); expect(c.status()).toContain('Absurda'); });
  it('V14 H3: amortización válida no se modifica y no genera aviso de ajuste', () => { const { c } = boot({ [LEGACY_STORAGE_KEY]: v1('Normal', [{ id: 'a', type: 'single', amount: 5000, month: 12 }]) }); expect(c.mortgages()[0].scenarios[0].amortizations[0].amount).toBe(5000); expect(c.status()).not.toContain('Se ajustó'); expect(c.status()).toContain('Se migró 1 oferta'); });
  it('V15 H3: la reparación NO se aplica a datos v2 (se sigue rechazando)', () => { const mk = { id: 'x', name: 'V2mala', bank: 'B', amount: 50000, years: 10, interestRate: 3, rateType: 'fixed', cancellationFees: { partial: [], total: [] }, updatedAt: 'x', scenarios: [{ id: 's', name: 'Base', bonuses: [], mode: 'reduceInstallment', amortizations: [{ id: 'a', name: 'a', active: true, type: 'single', reductionType: 'payment', amount: 999999, month: 6 }] }] }; const { c } = boot({ [STORAGE_KEY]: JSON.stringify({ schemaVersion: 2, mortgages: [mk] }) }); expect(c.mortgages().length).toBe(0); expect(c.status()).toContain('0 de 1'); });
  it('V16 H3: conserva la copia v1-backup literal y no borra la clave v1', () => { const raw = v1('Antigua', [{ id: 'a', type: 'single', amount: 999999, month: 6 }]); boot({ [LEGACY_STORAGE_KEY]: raw }); expect(localStorage.getItem('hipoteca-comparador-v1-backup')).toBe(raw); expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBe(raw); });
  it('V17 mezcla: 3 ofertas v1 (válida, ajustable, descartable) → 2 migradas, 1 descartada, avisos correctos', () => { const o = (id: string, name: string, amort: object[], years = 10) => ({ id, name, bank: 'B', amount: 50000, years, interestRate: 3, rateType: 'fixed', bonuses: [], amortizations: amort, updatedAt: 'x' }); const raw = JSON.stringify({ mortgages: [o('1', 'Buena', []), o('2', 'Ajustable', [{ id: 'a', type: 'single', amount: 999999, month: 6 }]), o('3', 'Rota', [], 300)] }); const { c } = boot({ [LEGACY_STORAGE_KEY]: raw }); expect(c.mortgages().length).toBe(2); expect(c.status()).toMatch(/Se migraron 2 ofertas/); expect(c.status()).toContain('Se descartó 1 oferta: «Rota»'); expect(c.status()).toContain('Ajustable'); });
});
