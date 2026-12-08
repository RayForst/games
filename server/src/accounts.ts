import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AccountMethod, AccountSession, FighterSummary, Methods } from '@/net/protocol';
import type { Result } from './core';

// Учётки: логин и пароль, сейв бойца лежит на сервере — можно зайти с другого устройства.
// Сервер сейв не разбирает (это строка из AsyncStorage телефона) и ничего в нём не проверяет:
// боёв на сервере пока нет, так что это хранилище, а не судья. Пароль — scrypt с солью,
// сессия — случайный токен, на диске только его sha256.

export interface AccountRecord {
  id: string;
  login: string;
  salt: string;
  hash: string;
  /** sha256 токенов сессий: по одной на устройство, старые вытесняются. */
  sessions: string[];
  /** Номер версии сейва: растёт на каждую запись. 0 — бойца ещё нет. */
  rev: number;
  summary: FighterSummary | null;
  createdAt: number;
  lastSeenAt: number;
}

export interface AccountStore {
  accounts: AccountRecord[];
  touch(): void;
  flush(): void;
  readSave(id: string): string | null;
  writeSave(id: string, save: string): void;
}

export const MAX_SAVE = 512 * 1024;
const MAX_ACCOUNTS = 5000;
const MAX_SESSIONS = 8;
const LOGIN_LEN: [number, number] = [3, 20];
const PASSWORD_LEN: [number, number] = [6, 72];
/** После стольких промахов подряд логин отдыхает. */
const MAX_FAILS = 5;
const LOCK_MS = 60_000;

const ok = <T>(result: T): Result<T> => ({ ok: true, result });
const fail = (reason: string): Result<never> => ({ ok: false, reason });
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function memoryAccountStore(): AccountStore {
  const saves = new Map<string, string>();
  return { accounts: [], touch() {}, flush() {}, readSave: (id) => saves.get(id) ?? null, writeSave: (id, save) => void saves.set(id, save) };
}

/** Папка: `accounts.json` (учётки без сейвов) и по файлу `save-<id>.json` на бойца. Запись атомарная. */
export function fileAccountStore(dir: string, delayMs = 200): AccountStore {
  const index = join(dir, 'accounts.json');
  let accounts: AccountRecord[] = [];
  try {
    const raw = JSON.parse(readFileSync(index, 'utf8')) as { accounts?: AccountRecord[] };
    if (Array.isArray(raw.accounts)) accounts = raw.accounts;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  const atomic = (path: string, text: string) => {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(`${path}.tmp`, text, { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  };
  let timer: NodeJS.Timeout | null = null;
  const write = () => {
    timer = null;
    atomic(index, JSON.stringify({ version: 1, accounts: store.accounts }));
  };
  const store: AccountStore = {
    accounts,
    touch() {
      if (!timer) timer = setTimeout(write, delayMs);
    },
    flush() {
      if (timer) clearTimeout(timer);
      write();
    },
    readSave(id) {
      try {
        return readFileSync(join(dir, `save-${id}.json`), 'utf8');
      } catch {
        return null;
      }
    },
    writeSave(id, save) {
      atomic(join(dir, `save-${id}.json`), save);
    },
  };
  return store;
}

export function validateLogin(login: string): string | null {
  if (login.length < LOGIN_LEN[0]) return `Логин от ${LOGIN_LEN[0]} знаков`;
  if (login.length > LOGIN_LEN[1]) return `Логин до ${LOGIN_LEN[1]} знаков`;
  if (!/^[a-zа-яё0-9_.-]+$/i.test(login)) return 'Логин: буквы, цифры, точка, дефис, подчёркивание';
  return null;
}

export function validatePassword(password: string): string | null {
  if (password.length < PASSWORD_LEN[0]) return `Пароль от ${PASSWORD_LEN[0]} знаков`;
  if (password.length > PASSWORD_LEN[1]) return `Пароль до ${PASSWORD_LEN[1]} знаков`;
  return null;
}

function cleanSummary(s: unknown): FighterSummary | null {
  if (!s || typeof s !== 'object') return null;
  const r = s as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim().slice(0, 16) : '';
  if (name.length < 2) return null;
  const int = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
  const word = (v: unknown) => (typeof v === 'string' && /^[a-z]{2,12}$/.test(v) ? v : undefined);
  return { name, level: int(r.level, 999), rating: int(r.rating, 1_000_000), side: word(r.side), race: word(r.race) };
}

export class Accounts {
  private readonly now: () => number;
  private readonly fails = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly store: AccountStore,
    opts: { now?: () => number } = {},
  ) {
    this.now = opts.now ?? (() => Date.now());
  }

  get count(): number {
    return this.store.accounts.length;
  }

  private find(login: string): AccountRecord | undefined {
    const key = login.toLowerCase();
    return this.store.accounts.find((a) => a.login.toLowerCase() === key);
  }

  private bySession(token: unknown): AccountRecord | undefined {
    if (typeof token !== 'string' || token.length < 16) return undefined;
    const h = sha(token);
    return this.store.accounts.find((a) => a.sessions.includes(h));
  }

  private hash(password: string, salt: string): Buffer {
    return scryptSync(password.normalize('NFKC'), Buffer.from(salt, 'hex'), 32);
  }

  private open(a: AccountRecord): AccountSession {
    const token = randomBytes(24).toString('hex');
    a.sessions = [...a.sessions, sha(token)].slice(-MAX_SESSIONS);
    a.lastSeenAt = this.now();
    this.store.touch();
    return { login: a.login, token, rev: a.rev };
  }

  private putSave(a: AccountRecord, save: string, summary: unknown) {
    this.store.writeSave(a.id, save);
    a.rev += 1;
    a.summary = cleanSummary(summary) ?? a.summary;
    a.lastSeenAt = this.now();
    this.store.touch();
  }

  private checkSave(save: unknown): string | null {
    if (typeof save !== 'string' || save.length < 2) return 'Нет сейва';
    if (save.length > MAX_SAVE) return 'Сейв слишком большой';
    return null;
  }

  register(p: Methods['account.register']['params']): Result<AccountSession> {
    const login = typeof p?.login === 'string' ? p.login.trim() : '';
    const password = typeof p?.password === 'string' ? p.password : '';
    const bad = validateLogin(login) ?? validatePassword(password);
    if (bad) return fail(bad);
    if (this.find(login)) return fail('Логин занят');
    if (this.store.accounts.length >= MAX_ACCOUNTS) return fail('Клуб полон, запись закрыта');
    if (p.save != null) {
      const s = this.checkSave(p.save);
      if (s) return fail(s);
    }
    const salt = randomBytes(16).toString('hex');
    const now = this.now();
    const a: AccountRecord = { id: `a_${randomBytes(6).toString('hex')}`, login, salt, hash: this.hash(password, salt).toString('hex'), sessions: [], rev: 0, summary: null, createdAt: now, lastSeenAt: now };
    this.store.accounts.push(a);
    if (p.save != null) this.putSave(a, p.save, p.summary);
    return ok(this.open(a));
  }

  login(p: Methods['account.login']['params']): Result<Methods['account.login']['result']> {
    const login = typeof p?.login === 'string' ? p.login.trim() : '';
    const password = typeof p?.password === 'string' ? p.password : '';
    if (!login || !password) return fail('Нужны логин и пароль');
    const key = login.toLowerCase();
    const now = this.now();
    const f = this.fails.get(key);
    if (f && f.count >= MAX_FAILS && f.until > now) return fail('Слишком много попыток. Подожди минуту');
    const a = this.find(login);
    // Нет такого логина — всё равно считаем хэш: по времени ответа не понять, есть учётка или нет.
    const got = this.hash(password, a?.salt ?? '00');
    if (!a || !timingSafeEqual(got, Buffer.from(a.hash, 'hex'))) {
      const count = f && f.until > now ? f.count + 1 : 1;
      this.fails.set(key, { count, until: now + LOCK_MS });
      if (this.fails.size > 10_000) this.fails.clear();
      return fail('Логин или пароль не подходят');
    }
    this.fails.delete(key);
    return ok({ ...this.open(a), save: a.rev > 0 ? this.store.readSave(a.id) : null });
  }

  pull(p: Methods['account.pull']['params']): Result<Methods['account.pull']['result']> {
    const a = this.bySession(p?.token);
    if (!a) return fail(NO_SESSION);
    if (p.haveRev === a.rev || a.rev === 0) return ok({ rev: a.rev, save: null });
    return ok({ rev: a.rev, save: this.store.readSave(a.id) });
  }

  push(p: Methods['account.push']['params']): Result<Methods['account.push']['result']> {
    const a = this.bySession(p?.token);
    if (!a) return fail(NO_SESSION);
    const s = this.checkSave(p.save);
    if (s) return fail(s);
    if (p.baseRev !== a.rev) return ok({ rev: a.rev, accepted: false });
    this.putSave(a, p.save, p.summary);
    return ok({ rev: a.rev, accepted: true });
  }

  logout(p: Methods['account.logout']['params']): Result<null> {
    const a = this.bySession(p?.token);
    if (a) {
      const h = sha(p.token);
      a.sessions = a.sessions.filter((x) => x !== h);
      this.store.touch();
    }
    return ok(null);
  }

  top(p: Methods['account.top']['params']): Result<FighterSummary[]> {
    const limit = Math.max(1, Math.min(100, typeof p?.limit === 'number' ? Math.floor(p.limit) : 50));
    const list = this.store.accounts.flatMap((a) => (a.summary ? [a.summary] : []));
    list.sort((x, y) => y.rating - x.rating || y.level - x.level || x.name.localeCompare(y.name, 'ru'));
    return ok(list.slice(0, limit));
  }

  handle(method: AccountMethod, params: unknown): Result<unknown> {
    const p = (params ?? {}) as never;
    try {
      switch (method) {
        case 'account.register':
          return this.register(p);
        case 'account.login':
          return this.login(p);
        case 'account.pull':
          return this.pull(p);
        case 'account.push':
          return this.push(p);
        case 'account.logout':
          return this.logout(p);
        case 'account.top':
          return this.top(p);
      }
    } catch (e) {
      console.error(`[accounts] ${method} упал:`, e);
      return fail('Сервер споткнулся');
    }
  }
}

/** Причина-маркер: телефон по ней понимает, что сессию надо забыть. */
export const NO_SESSION = 'Сессия закончилась. Войди заново';
