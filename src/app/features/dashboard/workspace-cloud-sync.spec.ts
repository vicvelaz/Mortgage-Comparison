import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import {
  FirebaseAuthService,
  type FirebaseAuthState,
  type FirebaseUserSummary,
} from '../../core/auth/firebase-auth';
import type { Mortgage } from '../../domain/mortgage/mortgage.model';
import {
  serializeMortgages,
  STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  LEGACY_BACKUP_KEY,
} from '../../data-access/local-storage/mortgage-storage';
import {
  FirebaseMortgageSyncService,
  mergeMortgageCollections,
  type MortgageRemoteStore,
} from '../../data-access/firebase/firebase-mortgage-sync';
import { FirebaseMortgageRepository } from '../../data-access/firebase/firebase-mortgage-repository';
import { Workspace } from './workspace';

const user: FirebaseUserSummary = {
  uid: 'account-1',
  displayName: 'Ana',
  email: 'ana@example.com',
  photoURL: null,
};

function mortgage(id: string, updatedAt = '2026-01-01T10:00:00.000Z'): Mortgage {
  return {
    id,
    name: `Oferta ${id}`,
    bank: 'Banco',
    amount: 180000,
    years: 25,
    interestRate: 3.1,
    rateType: 'fixed',
    cancellationFees: { partial: [], total: [] },
    scenarios: [
      {
        id: `scenario-${id}`,
        name: 'Base',
        mode: 'reduceInstallment',
        bonuses: [],
        amortizations: [],
      },
    ],
    updatedAt,
  };
}

class FakeMortgageRemoteStore implements MortgageRemoteStore {
  saved: Mortgage[] = [];
  deleted: string[] = [];
  watches = 0;

  constructor(public records: Mortgage[]) {}

  async list(): Promise<Mortgage[]> {
    return [...this.records];
  }

  async saveIfNewer(_uid: string, saved: Mortgage): Promise<boolean> {
    const current = this.records.find((mortgage) => mortgage.id === saved.id);
    if (current && Date.parse(current.updatedAt) >= Date.parse(saved.updatedAt)) return false;
    this.saved.push(saved);
    this.records = mergeMortgageCollections([saved], this.records);
    return true;
  }

  async delete(_uid: string, mortgageId: string): Promise<void> {
    this.deleted.push(mortgageId);
    this.records = this.records.filter((mortgage) => mortgage.id !== mortgageId);
  }

  async deleteIfOlder(uid: string, mortgageId: string, _deletedAt: string): Promise<boolean> {
    await this.delete(uid, mortgageId);
    return true;
  }

  watch(
    _uid: string,
    _onMortgages: (mortgages: Mortgage[]) => void,
    _onError: (error: unknown) => void,
  ): () => void {
    this.watches += 1;
    return () => undefined;
  }
}

function setup(remoteRecords: Mortgage[]) {
  const guest = [
    mortgage('guest-only'),
    mortgage('shared', '2026-01-03T10:00:00.000Z'),
  ];
  const guestSnapshot = serializeMortgages(guest);
  localStorage.setItem(STORAGE_KEY, guestSnapshot);

  const authState = signal<FirebaseAuthState>({ kind: 'authenticated', user });
  const auth = {
    state: authState,
    signOut: vi.fn(async () => {
      authState.set({ kind: 'guest' });
    }),
  };
  const remote = new FakeMortgageRemoteStore(remoteRecords);
  TestBed.configureTestingModule({
    imports: [Workspace],
    providers: [
      provideRouter(routes),
      { provide: FirebaseAuthService, useValue: auth },
      { provide: FirebaseMortgageRepository, useValue: remote },
    ],
  });
  const fixture = TestBed.createComponent(Workspace);
  const workspace = fixture.componentInstance;
  fixture.detectChanges();

  return { auth, authState, fixture, guestSnapshot, remote, workspace };
}

async function waitForReconciliation(workspace: Workspace): Promise<void> {
  await vi.waitFor(() => {
    expect(workspace.reconciliation()).not.toBeNull();
  });
}

describe('Workspace account reconciliation', () => {
  it.each([{ account: [] }, { account: [mortgage('account-only')] }])(
    'discards guest offers and activates only account data: %j',
    async ({ account }) => {
      const { fixture, remote, workspace } = setup(account);
      await waitForReconciliation(workspace);
      localStorage.setItem(LEGACY_STORAGE_KEY, 'legacy guest data');
      localStorage.setItem(LEGACY_BACKUP_KEY, 'guest backup');
      localStorage.setItem(`${STORAGE_KEY}-backup-123`, 'guest backup');

      workspace.discardGuestOffers();

      expect(workspace.mortgages()).toEqual(account);
      expect(workspace.accountSyncActive()).toBe(true);
      expect(workspace.reconciliation()).toBeNull();
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
      expect(localStorage.getItem(LEGACY_BACKUP_KEY)).toBeNull();
      expect(localStorage.getItem(`${STORAGE_KEY}-backup-123`)).toBeNull();
      expect(remote.saved).toEqual([]);
      expect(remote.deleted).toEqual([]);
      expect(remote.watches).toBe(1);
      if (account.length === 0) {
        expect(workspace.selectedIds()).toEqual([]);
        expect(workspace.selectedScenarioId()).toBe('');
      }
      fixture.destroy();
    },
  );

  it('clears mortgage storage and the visible account on sign-out without removing other settings', async () => {
    const { fixture, workspace } = setup([mortgage('account-only')]);
    await waitForReconciliation(workspace);
    workspace.confirmAccountTransfer();
    const sync = TestBed.inject(FirebaseMortgageSyncService);
    await vi.waitFor(() => expect(sync.status().kind).toBe('synced'));
    localStorage.setItem(`${STORAGE_KEY}:pending:${user.uid}`, 'pending data');
    localStorage.setItem(`${STORAGE_KEY}:user:other-account`, 'other account data');
    localStorage.setItem(LEGACY_STORAGE_KEY, 'legacy data');
    localStorage.setItem(LEGACY_BACKUP_KEY, 'legacy backup');
    localStorage.setItem(`${STORAGE_KEY}-backup-123`, 'backup');
    localStorage.setItem('unrelated-preference', 'keep');

    await workspace.signOut();
    fixture.detectChanges();

    expect(workspace.mortgages()).toEqual([]);
    expect(workspace.selectedIds()).toEqual([]);
    expect(workspace.accountSyncActive()).toBe(false);
    expect(sync.readCache(user.uid)).toBeNull();
    expect(sync.pendingOperations(user.uid)).toEqual([]);
    expect(localStorage.getItem(`${STORAGE_KEY}:user:other-account`)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_BACKUP_KEY)).toBeNull();
    expect(localStorage.getItem(`${STORAGE_KEY}-backup-123`)).toBeNull();
    expect(localStorage.getItem('unrelated-preference')).toBe('keep');
    localStorage.removeItem('unrelated-preference');
    fixture.destroy();
  });

  it('activates the merged account only after confirmation and preserves guest data', async () => {
    const remoteOnly = mortgage('account-only');
    const remoteShared = mortgage('shared', '2026-01-02T10:00:00.000Z');
    const { fixture, guestSnapshot, remote, workspace } = setup([remoteOnly, remoteShared]);
    await waitForReconciliation(workspace);

    expect(remote.saved).toEqual([]);
    workspace.confirmAccountTransfer();

    await vi.waitFor(() => {
      expect(remote.saved.map((item) => item.id)).toEqual(['guest-only', 'shared']);
    });
    expect(workspace.mortgages().map((item) => item.id)).toEqual([
      'account-only',
      'shared',
      'guest-only',
    ]);
    expect(remote.records.find((item) => item.id === 'shared')?.updatedAt).toBe(
      '2026-01-03T10:00:00.000Z',
    );
    expect(localStorage.getItem(STORAGE_KEY)).toBe(guestSnapshot);
    expect(workspace.accountSyncActive()).toBe(true);

    fixture.destroy();
  });

  it('defers without activating sync or changing local and remote offers', async () => {
    const remoteRecords = [mortgage('account-only'), mortgage('shared')];
    const { fixture, guestSnapshot, remote, workspace } = setup(remoteRecords);
    await waitForReconciliation(workspace);
    const remoteSnapshot = [...remote.records];

    workspace.deferAccountTransfer();

    expect(workspace.reconciliation()).toBeNull();
    expect(workspace.mortgages().map((item) => item.id)).toEqual(['guest-only', 'shared']);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(guestSnapshot);
    expect(remote.records).toEqual(remoteSnapshot);
    expect(remote.saved).toEqual([]);
    expect(remote.deleted).toEqual([]);
    expect(remote.watches).toBe(0);
    expect(TestBed.inject(FirebaseMortgageSyncService).pendingOperations(user.uid)).toEqual([]);

    fixture.destroy();
  });

  it('cancels sign-in without changing local or remote offers', async () => {
    const remoteRecords = [mortgage('account-only'), mortgage('shared')];
    const { auth, authState, fixture, guestSnapshot, remote, workspace } = setup(remoteRecords);
    await waitForReconciliation(workspace);
    const remoteSnapshot = [...remote.records];

    workspace.cancelAccountTransfer();
    await vi.waitFor(() => {
      expect(authState()).toEqual({ kind: 'guest' });
    });

    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(workspace.reconciliation()).toBeNull();
    expect(workspace.mortgages().map((item) => item.id)).toEqual(['guest-only', 'shared']);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(guestSnapshot);
    expect(remote.records).toEqual(remoteSnapshot);
    expect(remote.saved).toEqual([]);
    expect(remote.deleted).toEqual([]);
    expect(remote.watches).toBe(0);

    fixture.destroy();
  });
});
