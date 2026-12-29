import * as Dialog from '@radix-ui/react-dialog';
import { Cloud, CloudOff, Lock, RefreshCw, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { cn } from '../lib/cn';
import { useSync } from '../sync/SyncProvider';

function fieldClass(): string {
  return 'w-full rounded-lg border border-line bg-panel px-3 py-2 text-[13px] text-ink outline-none transition-colors placeholder:text-faint focus:border-accent';
}

function formatSyncTime(value: number | null): string {
  if (!value) return 'Not synced yet';
  return `Last synced ${new Date(value).toLocaleTimeString()}`;
}

export function SyncControl() {
  const sync = useSync();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const label = !sync.configured
    ? 'Sync unavailable'
    : !sync.userId
      ? 'Sign in to sync'
      : sync.unlocked
        ? sync.phase === 'syncing'
          ? 'Syncing…'
          : 'Sync connected'
        : sync.hasVault
          ? 'Unlock sync'
          : 'Set up sync';
  const statusText = !sync.configured
    ? 'Supabase is not configured.'
    : sync.userId
      ? sync.unlocked
        ? formatSyncTime(sync.lastSyncedAt)
        : 'Encrypted end-to-end'
      : 'Local-only right now';

  function close(nextOpen: boolean) {
    if (!nextOpen) {
      setOpen(false);
      setLocalError(null);
      setInfo(null);
      setConfirmDelete(false);
      setPassword('');
      setPassphrase('');
      setConfirmPassphrase('');
    }
  }

  async function handleAuth(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);
    setInfo(null);
    try {
      if (mode === 'signup') {
        const message = await sync.signUp(email, password);
        if (message) setInfo(message);
        else setPassword('');
      } else {
        await sync.signIn(email, password);
        setPassword('');
      }
    } catch (caught) {
      setLocalError(caught instanceof Error ? caught.message : 'Authentication failed.');
    }
  }

  async function handleConnect(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);
    setInfo(null);
    if (!sync.hasVault && passphrase !== confirmPassphrase) {
      setLocalError('Passphrases do not match.');
      return;
    }
    try {
      await sync.connect(passphrase);
      setPassphrase('');
      setConfirmPassphrase('');
      if (sync.hasVault) setInfo('Sync unlocked.');
    } catch (caught) {
      setLocalError(caught instanceof Error ? caught.message : 'Could not connect sync.');
    }
  }

  async function handleSyncNow() {
    setLocalError(null);
    try {
      await sync.syncNow();
    } catch (caught) {
      setLocalError(caught instanceof Error ? caught.message : 'Sync failed.');
    }
  }

  async function handleDelete() {
    setLocalError(null);
    try {
      await sync.deleteCloudData();
      setConfirmDelete(false);
    } catch (caught) {
      setLocalError(caught instanceof Error ? caught.message : 'Could not delete cloud data.');
    }
  }

  async function handleSignOut() {
    await sync.signOut();
    setEmail('');
    setPassword('');
    setPassphrase('');
    setConfirmPassphrase('');
    setConfirmDelete(false);
  }

  const error = localError ?? sync.error;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
        data-testid="sync-button"
      >
        {sync.unlocked ? (
          <Cloud size={16} aria-hidden="true" />
        ) : (
          <CloudOff size={16} aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate">{label}</span>
          <span className="block truncate text-[11px] font-normal text-faint">{statusText}</span>
        </span>
      </button>

      <Dialog.Root open={open} onOpenChange={close}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog-content p-6" aria-describedby="sync-description">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Dialog.Title className="text-[17px] font-semibold tracking-[-0.01em] text-ink">
                  Sync
                </Dialog.Title>
                <Dialog.Description id="sync-description" className="mt-1 text-[13px] leading-5 text-muted">
                  Optional encrypted sync to your Supabase project. Local tasks remain available offline.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button type="button" className="icon-btn -mt-1 -mr-1" aria-label="Close sync">
                  <X size={17} />
                </button>
              </Dialog.Close>
            </div>

            {!sync.configured ? (
              <p className="mt-5 rounded-lg bg-sidebar px-3 py-3 text-[13px] leading-5 text-muted">
                Sync is not configured in this build. Add{' '}
                <code className="text-[12px]">VITE_SUPABASE_URL</code> and a publishable key to enable
                it.
              </p>
            ) : !sync.userId ? (
              <form className="mt-5 space-y-3" onSubmit={handleAuth}>
                <div className="flex rounded-lg bg-sidebar p-1 text-[13px] font-medium">
                  <button
                    type="button"
                    className={cn(
                      'flex-1 rounded-md px-2 py-1.5 transition-colors',
                      mode === 'signin' ? 'bg-canvas text-ink shadow-sm' : 'text-muted hover:text-ink',
                    )}
                    onClick={() => setMode('signin')}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    className={cn(
                      'flex-1 rounded-md px-2 py-1.5 transition-colors',
                      mode === 'signup' ? 'bg-canvas text-ink shadow-sm' : 'text-muted hover:text-ink',
                    )}
                    onClick={() => setMode('signup')}
                  >
                    Create account
                  </button>
                </div>
                <label className="block text-[13px] font-medium text-ink">
                  Email
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    className={cn(fieldClass(), 'mt-1')}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                  />
                </label>
                <label className="block text-[13px] font-medium text-ink">
                  Password
                  <input
                    type="password"
                    required
                    minLength={mode === 'signup' ? 12 : undefined}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    className={cn(fieldClass(), 'mt-1')}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={mode === 'signup' ? 'At least 12 characters' : 'Your password'}
                  />
                </label>
                <p className="text-xs leading-5 text-faint">
                  Uses Supabase email/password auth. No Google account or token is required.
                </p>
                {error && <p className="text-[13px] text-danger">{error}</p>}
                {info && <p className="text-[13px] text-accent">{info}</p>}
                <button type="submit" className="btn btn-primary w-full" disabled={sync.busy}>
                  {mode === 'signup' ? 'Create account' : 'Sign in'}
                </button>
              </form>
            ) : (
              <div className="mt-5 space-y-4">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-sidebar px-3 py-2 text-[13px]">
                  <span className="min-w-0 truncate text-ink">{sync.userEmail}</span>
                  <button
                    type="button"
                    className="shrink-0 text-xs font-medium text-muted hover:text-ink"
                    onClick={() => void handleSignOut()}
                  >
                    Sign out
                  </button>
                </div>

                {!sync.unlocked ? (
                  <form className="space-y-3" onSubmit={handleConnect}>
                    <p className="text-[13px] leading-5 text-muted">
                      {sync.hasVault
                        ? 'Enter your sync passphrase to unlock encrypted sync.'
                        : 'Create an end-to-end encryption passphrase, or enter the existing passphrase if this account already syncs on another device. It is never sent to Supabase and cannot be recovered if lost.'}
                    </p>
                    <label className="block text-[13px] font-medium text-ink">
                      Sync passphrase
                      <input
                        type="password"
                        required
                        autoComplete="off"
                        className={cn(fieldClass(), 'mt-1')}
                        value={passphrase}
                        onChange={(event) => setPassphrase(event.target.value)}
                        placeholder="At least 12 characters, strong"
                      />
                    </label>
                    {!sync.hasVault && (
                      <label className="block text-[13px] font-medium text-ink">
                        Confirm passphrase
                        <input
                          type="password"
                          required
                          autoComplete="off"
                          className={cn(fieldClass(), 'mt-1')}
                          value={confirmPassphrase}
                          onChange={(event) => setConfirmPassphrase(event.target.value)}
                        />
                      </label>
                    )}
                    {error && <p className="text-[13px] text-danger">{error}</p>}
                    {info && <p className="text-[13px] text-accent">{info}</p>}
                    <button type="submit" className="btn btn-primary w-full" disabled={sync.busy}>
                      {sync.hasVault ? 'Unlock sync' : 'Set up encrypted sync'}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-2.5 text-[13px] text-muted">
                      <Lock size={15} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        Unlocked · {formatSyncTime(sync.lastSyncedAt)}
                      </span>
                    </div>
                    {error && <p className="text-[13px] text-danger">{error}</p>}
                    {info && <p className="text-[13px] text-accent">{info}</p>}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn btn-primary flex-1"
                        onClick={() => void handleSyncNow()}
                        disabled={sync.busy || sync.phase === 'syncing'}
                      >
                        <RefreshCw
                          size={15}
                          className={sync.phase === 'syncing' ? 'animate-spin' : undefined}
                          aria-hidden="true"
                        />
                        {sync.phase === 'syncing' ? 'Syncing…' : 'Sync now'}
                      </button>
                      <button type="button" className="btn btn-secondary" onClick={sync.lock}>
                        Lock
                      </button>
                    </div>
                    {!confirmDelete ? (
                      <button
                        type="button"
                        className="flex items-center gap-1.5 text-xs font-medium text-danger hover:underline"
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        Delete cloud sync data
                      </button>
                    ) : (
                      <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-[13px] leading-5">
                        <p className="text-ink">
                          Delete the encrypted cloud copy? Local tasks stay on this device, other devices
                          must reset sync, and provider backups may persist until retention expires.
                        </p>
                        <div className="mt-2 flex gap-2">
                          <button type="button" className="btn btn-danger" onClick={() => void handleDelete()}>
                            Delete cloud copy
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setConfirmDelete(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              </div>
            )}

            <p className="mt-5 rounded-lg bg-sidebar px-3 py-2.5 text-xs leading-5 text-muted">
              Remote task content is encrypted on this device. Supabase sees account and sync metadata,
              not task text. Local browser data and exported backups are not encrypted.
            </p>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
