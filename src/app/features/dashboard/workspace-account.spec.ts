import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { FirebaseAuthService, type FirebaseAuthState } from '../../core/auth/firebase-auth';
import { FirebaseMortgageRepository } from '../../data-access/firebase/firebase-mortgage-repository';
import { serializeMortgages, STORAGE_KEY } from '../../data-access/local-storage/mortgage-storage';
import type { Mortgage } from '../../domain/mortgage/mortgage.model';
import { Workspace } from './workspace';

const user = { uid: 'account-1', email: 'ana@example.com', displayName: null, photoURL: null };
const authenticated = { kind: 'authenticated', user } as const;

function mortgage(id: string): Mortgage {
  return {
    id, name: id, bank: 'Banco', amount: 180000, years: 25, interestRate: 3,
    rateType: 'fixed', cancellationFees: { partial: [], total: [] },
    scenarios: [{ id: `${id}-base`, name: 'Base', mode: 'reduceInstallment', bonuses: [], amortizations: [] }],
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function setup(initial: FirebaseAuthState = { kind: 'guest' }) {
  localStorage.setItem(STORAGE_KEY, serializeMortgages([mortgage('invitado')]));
  const state = signal<FirebaseAuthState>(initial);
  const auth = {
    state,
    signOut: vi.fn(async () => state.set({ kind: 'guest' })),
  };
  const repository = {
    list: vi.fn(async (_uid: string): Promise<Mortgage[]> => [mortgage('cuenta')]),
    save: vi.fn(async (_uid: string, _mortgage: Mortgage) => {}),
  };
  TestBed.configureTestingModule({
    imports: [Workspace],
    providers: [
      provideRouter([]),
      { provide: FirebaseAuthService, useValue: auth },
      { provide: FirebaseMortgageRepository, useValue: repository },
    ],
  });
  const fixture = TestBed.createComponent(Workspace);
  const element: HTMLElement = fixture.nativeElement;
  return { fixture, element, workspace: fixture.componentInstance, state, repository };
}

afterEach(() => localStorage.clear());

it.each([{ account: [] }, { account: [mortgage('cuenta')] }])(
  'only opens the workspace after an access decision and never transfers guest offers',
  async ({ account }) => {
    const { fixture, element, workspace, state, repository } = setup();
    repository.list.mockResolvedValue(account);
    fixture.detectChanges();
    expect(element.querySelector('h1')?.textContent).toContain('Accede a tus ofertas');
    expect(element.querySelector('.sidebar')).toBeNull();

    workspace.continueAsGuest();
    fixture.detectChanges();
    expect(element.querySelector('.sidebar')?.textContent).toContain('Modo invitado');
    expect(workspace.mortgages().map(({ id }) => id)).toEqual(['invitado']);
    localStorage.setItem(`${STORAGE_KEY}:pending:${user.uid}`, 'old queue');
    state.set(authenticated);
    fixture.detectChanges();
    expect(element.querySelector('.sidebar')).toBeNull();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(repository.list).toHaveBeenCalledWith(user.uid);
    expect(repository.save).not.toHaveBeenCalled();
    expect(workspace.mortgages()).toEqual(account);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(`${STORAGE_KEY}:pending:${user.uid}`)).toBeNull();
    expect(element.querySelector('.sidebar')?.textContent).toContain('Sesión iniciada');
    expect(element.querySelector('.sidebar')?.textContent).not.toContain('Modo invitado');
  },
);

it('does not fall back to guest data when the server fails and can retry loading', async () => {
  const { fixture, element, workspace, repository } = setup(authenticated);
  repository.list.mockRejectedValueOnce(new Error('Sin conexión'));
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(workspace.mortgages()).toEqual([]);
  expect(element.querySelector('.access-panel [role="alert"]')?.textContent).toContain('Sin conexión');

  workspace.retryAccountLoad();
  await fixture.whenStable();
  expect(workspace.mortgages().map(({ id }) => id)).toEqual(['cuenta']);
  await workspace.signOut();
  fixture.detectChanges();
  expect(element.querySelector('h1')?.textContent).toContain('Accede a tus ofertas');
  expect(workspace.mortgages()).toEqual([]);
});

it('only publishes a saved offer and success toast after Firestore confirms it', async () => {
  const { fixture, element, workspace, repository } = setup(authenticated);
  fixture.detectChanges();
  await fixture.whenStable();
  workspace.draft = { ...mortgage('nueva'), startDate: '' };
  repository.save.mockRejectedValueOnce(new Error('Permiso denegado'));
  await workspace.saveMortgage();
  fixture.detectChanges();
  expect(workspace.mortgages().map(({ id }) => id)).toEqual(['cuenta']);
  expect(element.querySelector('.workspace-toast[role="alert"]')?.textContent).toContain('Permiso denegado');

  let finish = () => {};
  repository.save.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  const saving = workspace.saveMortgage();
  expect(workspace.mortgages().map(({ id }) => id)).toEqual(['cuenta']);
  finish();
  await saving;
  fixture.detectChanges();
  expect(repository.save.mock.lastCall?.[1]).not.toHaveProperty('startDate');
  expect(workspace.mortgages().map(({ id }) => id)).toEqual(['nueva', 'cuenta']);
  expect(element.querySelector('.workspace-toast[role="status"]')?.textContent).toContain('Oferta guardada.');
});
