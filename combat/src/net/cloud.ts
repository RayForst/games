import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { useGame } from '@/store/useGame';
import { BACKEND_MODE, BACKEND_URL } from './backend';
import type { AccountMethod, AccountSession, FighterSummary, Methods } from './protocol';

// Учётка: логин и пароль на сервере, боец хранится там же — можно зайти с другого устройства.
// Телефон по-прежнему играет из своего сейва (AsyncStorage), а сюда кладёт его копию: раз в
// `SYNC_MS`, при уходе в фон и перед выходом. Сервер сейв не разбирает — это та же строка, что
// пишет zustand persist. Если на сервере версия новее (играли с другого устройства), побеждает
// сервер: сейв заменяется, игрока возвращает на стартовую страницу (`kicks`).
//
// Без сервера (`EXPO_PUBLIC_BACKEND_URL` пуст) учёток нет: `CLOUD_ENABLED === false`, игра офлайн.

export const CLOUD_ENABLED = BACKEND_MODE === 'server';

const SESSION_KEY = 'combat.account';
/** Ключ сейва игры — `persist.name` в `store/useGame.ts`. */
const SAVE_KEY = 'combat-save-v1';
const SYNC_MS = 20_000;
const TIMEOUT_MS = 12_000;
/** Сервер отвечает так, когда токен сессии больше не годится (см. `NO_SESSION` в server/src/accounts.ts). */
const NO_SESSION = 'Сессия закончилась';

type Reply<T> = { ok: true; result: T } | { ok: false; reason: string };
export type CloudCheck = { ok: true } | { ok: false; reason: string };

interface CloudState {
  /** Сессия прочитана из хранилища (или её нет). */
  ready: boolean;
  session: AccountSession | null;
  /** Что сказать игроку на стартовой странице: «боец обновлён с сервера», «сессия закончилась». */
  notice: string | null;
  /** Растёт, когда сейв подменили с сервера посреди игры: корневой layout уводит на стартовую. */
  kicks: number;
}

export const useCloud = create<CloudState>(() => ({ ready: !CLOUD_ENABLED, session: null, notice: null, kicks: 0 }));

function toWsUrl(url: string): string {
  return url.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:').replace(/\/+$/, '');
}

/** Один запрос — одно соединение: учётка нужна редко, держать сокет незачем. */
function call<M extends AccountMethod>(method: M, params: Methods[M]['params']): Promise<Reply<Methods[M]['result']>> {
  return new Promise((resolve) => {
    let done = false;
    let ws: WebSocket | null = null;
    const finish = (r: Reply<Methods[M]['result']>) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        // уже закрыт
      }
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, reason: 'Сервер не отвечает' }), TIMEOUT_MS);
    try {
      ws = new WebSocket(toWsUrl(BACKEND_URL));
    } catch {
      finish({ ok: false, reason: 'Нет связи с сервером' });
      return;
    }
    ws.onopen = () => ws?.send(JSON.stringify({ id: 1, method, params }));
    ws.onmessage = (ev) => {
      try {
        const m = JSON.parse(String(ev.data)) as { id?: number } & Reply<Methods[M]['result']>;
        if (m.id === 1) finish(m.ok ? { ok: true, result: m.result } : { ok: false, reason: m.reason });
      } catch {
        // не наш кадр
      }
    };
    ws.onerror = () => finish({ ok: false, reason: 'Нет связи с сервером' });
    ws.onclose = () => finish({ ok: false, reason: 'Нет связи с сервером' });
  });
}

async function storeSession(session: AccountSession | null) {
  useCloud.setState({ session });
  try {
    if (session) await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else await AsyncStorage.removeItem(SESSION_KEY);
  } catch {
    // Хранилище недоступно: сессия проживёт до перезагрузки.
  }
}

async function localSave(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(SAVE_KEY);
  } catch {
    return null;
  }
}

function summary(): FighterSummary | null {
  const c = useGame.getState().character;
  return c ? { name: c.name, level: c.level, rating: c.rating, side: c.side, race: c.race } : null;
}

/** Последний сейв, который точно лежит на сервере: одинаковый не шлём. */
let synced: string | null = null;
let busy = false;

/**
 * Подменить сейв игры присланным с сервера (или стереть бойца, если на сервере его нет).
 * Кладём состояние в стор, а не в хранилище: стор сам запишет его, и никакой `tick()` между
 * записью и чтением не подсунет старого бойца. Следом `rehydrate()` — он доделывает нормализацию
 * старых сейвов (`onRehydrateStorage` в сторе).
 */
async function applySave(save: string | null) {
  if (save) {
    const parsed = JSON.parse(save) as { state?: object; version?: number };
    if (!parsed.state || typeof parsed.state !== 'object') throw new Error('Битый сейв');
    const opts = useGame.persist.getOptions();
    let state: unknown = parsed.state;
    if (parsed.version !== opts.version && opts.migrate) state = await opts.migrate(state, parsed.version ?? 0);
    useGame.setState(state as Partial<ReturnType<typeof useGame.getState>>);
    await useGame.persist.rehydrate();
  } else {
    useGame.getState().resetGame();
  }
  synced = save;
}

async function dropSession(notice: string) {
  synced = null;
  await storeSession(null);
  useCloud.setState({ notice });
}

/** Прочитать сессию при запуске. Вызывается один раз из корневого layout. */
export async function initCloud(): Promise<void> {
  if (!CLOUD_ENABLED || useCloud.getState().ready) return;
  let session: AccountSession | null = null;
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    const s = raw ? (JSON.parse(raw) as Partial<AccountSession>) : null;
    if (s && typeof s.login === 'string' && typeof s.token === 'string' && typeof s.rev === 'number') session = { login: s.login, token: s.token, rev: s.rev };
  } catch {
    // Битая запись — считаем, что не входили.
  }
  useCloud.setState({ ready: true, session });
  setInterval(() => void syncNow(), SYNC_MS);
}

/**
 * Завести учётку. Если боец на устройстве уже есть, он сразу уезжает на сервер;
 * нет — учётка пустая, боец ляжет туда после создания.
 */
export async function register(login: string, password: string): Promise<CloudCheck> {
  // Свежесозданный боец пишется в хранилище не мгновенно — берём сейв только если боец есть в сторе.
  const save = useGame.getState().character ? await localSave() : null;
  const r = await call('account.register', { login: login.trim(), password, save, summary: summary() });
  if (!r.ok) return r;
  synced = save;
  await storeSession(r.result);
  useCloud.setState({ notice: null });
  return { ok: true };
}

/** Войти: боец с сервера заменяет то, что лежит на устройстве. */
export async function login(login: string, password: string): Promise<CloudCheck> {
  const r = await call('account.login', { login: login.trim(), password });
  if (!r.ok) return r;
  const { save, ...session } = r.result;
  try {
    await applySave(save);
  } catch {
    return { ok: false, reason: 'Не вышло записать бойца на устройство' };
  }
  await storeSession(session);
  useCloud.setState({ notice: null });
  return { ok: true };
}

/**
 * Отправить бойца на сервер, если он изменился. `ok: false` — не дошло (нет связи);
 * если сервер оказался новее, сейв подменяется серверным и это тоже `ok`.
 */
export async function syncNow(): Promise<CloudCheck> {
  const { session } = useCloud.getState();
  if (!session) return { ok: true };
  if (busy) return { ok: false, reason: 'Уже отправляю' };
  if (!useGame.getState().character) return { ok: true };
  const save = await localSave();
  if (!save || save === synced) return { ok: true };
  busy = true;
  try {
    const r = await call('account.push', { token: session.token, baseRev: session.rev, save, summary: summary() });
    if (!r.ok) {
      if (r.reason.startsWith(NO_SESSION)) await dropSession('Сессия закончилась — войди заново. Боец на этом устройстве цел.');
      return r;
    }
    if (r.result.accepted) {
      synced = save;
      await storeSession({ ...session, rev: r.result.rev });
      return { ok: true };
    }
    return await takeServerSave(session, true);
  } finally {
    busy = false;
  }
}

async function takeServerSave(session: AccountSession, midGame: boolean): Promise<CloudCheck> {
  const r = await call('account.pull', { token: session.token, haveRev: session.rev });
  if (!r.ok) {
    if (r.reason.startsWith(NO_SESSION)) await dropSession('Сессия закончилась — войди заново. Боец на этом устройстве цел.');
    return r;
  }
  if (r.result.rev === session.rev || !r.result.save) return { ok: true };
  try {
    await applySave(r.result.save);
  } catch {
    return { ok: false, reason: 'Не вышло записать бойца на устройство' };
  }
  await storeSession({ ...session, rev: r.result.rev });
  useCloud.setState((s) => ({ notice: 'Боец обновлён с сервера: ты играл с другого устройства.', kicks: midGame ? s.kicks + 1 : s.kicks }));
  return { ok: true };
}

/** На стартовой странице и при возврате в приложение: вдруг с другого устройства наиграли новее. */
export async function refreshFromServer(midGame = false): Promise<CloudCheck> {
  const { session } = useCloud.getState();
  if (!session || busy) return { ok: true };
  busy = true;
  try {
    return await takeServerSave(session, midGame);
  } finally {
    busy = false;
  }
}

/** Выйти: сначала боец уезжает на сервер, потом стирается с устройства. Не доехал — не выходим. */
export async function logout(): Promise<CloudCheck> {
  const { session } = useCloud.getState();
  if (!session) return { ok: true };
  const sent = await syncNow();
  if (!sent.ok) return { ok: false, reason: `${sent.reason}. Боец не сохранён на сервере — выход отменён.` };
  void call('account.logout', { token: session.token });
  synced = null;
  await storeSession(null);
  useGame.getState().resetGame();
  useCloud.setState({ notice: null });
  return { ok: true };
}

/** Таблица бойцов для страницы «Рейтинг». */
export async function fetchTop(limit = 50): Promise<FighterSummary[]> {
  const r = await call('account.top', { limit });
  if (!r.ok) throw new Error(r.reason);
  return r.result;
}

export function clearNotice() {
  useCloud.setState({ notice: null });
}

/** Те же правила, что на сервере (`validateLogin`/`validatePassword`): чтобы не гонять запрос впустую. */
export function checkCredentials(login: string, password: string): string | null {
  const l = login.trim();
  if (l.length < 3) return 'Логин от 3 знаков';
  if (l.length > 20) return 'Логин до 20 знаков';
  if (!/^[a-zа-яё0-9_.-]+$/i.test(l)) return 'Логин: буквы, цифры, точка, дефис, подчёркивание';
  if (password.length < 6) return 'Пароль от 6 знаков';
  if (password.length > 72) return 'Пароль до 72 знаков';
  return null;
}
