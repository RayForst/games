import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { Accounts, NO_SESSION, fileAccountStore, memoryAccountStore } from './accounts';
import { createGameServer } from './server';
import { memoryStore } from './store';

const SAVE = JSON.stringify({ state: { character: { name: 'Толян' } }, version: 4 });

function must<T>(r: { ok: true; result: T } | { ok: false; reason: string }): T {
  if (!r.ok) throw new Error(r.reason);
  return r.result;
}

describe('учётки', () => {
  it('регистрация, вход с другого устройства и сейв', () => {
    const acc = new Accounts(memoryAccountStore());
    expect(acc.register({ login: 'ab', password: 'secret1' })).toMatchObject({ ok: false });
    expect(acc.register({ login: 'tolyan', password: '123' })).toMatchObject({ ok: false });
    expect(acc.register({ login: 'то лян', password: 'secret1' })).toMatchObject({ ok: false });
    const a = must(acc.register({ login: 'Tolyan', password: 'secret1', save: SAVE, summary: { name: 'Толян', level: 3, rating: 120, side: 'crown' } }));
    expect(a).toMatchObject({ login: 'Tolyan', rev: 1 });
    expect(acc.register({ login: 'tolyan', password: 'другой-пароль' })).toEqual({ ok: false, reason: 'Логин занят' });

    expect(acc.login({ login: 'tolyan', password: 'не тот' })).toEqual({ ok: false, reason: 'Логин или пароль не подходят' });
    expect(acc.login({ login: 'никто', password: 'secret1' })).toEqual({ ok: false, reason: 'Логин или пароль не подходят' });
    const b = must(acc.login({ login: 'TOLYAN', password: 'secret1' }));
    expect(b.save).toBe(SAVE);
    expect(b.token).not.toBe(a.token);

    // Второе устройство сыграло и записало; первое со старой версией получает отказ и забирает свежее.
    expect(must(acc.push({ token: b.token, baseRev: 1, save: SAVE + ' ', summary: { name: 'Толян', level: 4, rating: 150 } }))).toEqual({ rev: 2, accepted: true });
    expect(must(acc.push({ token: a.token, baseRev: 1, save: SAVE }))).toEqual({ rev: 2, accepted: false });
    expect(must(acc.pull({ token: a.token, haveRev: 1 }))).toEqual({ rev: 2, save: SAVE + ' ' });
    expect(must(acc.pull({ token: a.token, haveRev: 2 }))).toEqual({ rev: 2, save: null });
    expect(must(acc.top({}))).toEqual([{ name: 'Толян', level: 4, rating: 150, side: undefined, race: undefined }]);

    must(acc.logout({ token: a.token }));
    expect(acc.pull({ token: a.token })).toEqual({ ok: false, reason: NO_SESSION });
    expect(acc.pull({ token: b.token, haveRev: 2 })).toMatchObject({ ok: true });
  });

  it('учётка без бойца: регистрация до создания персонажа', () => {
    const acc = new Accounts(memoryAccountStore());
    const a = must(acc.register({ login: 'vasya', password: 'secret1' }));
    expect(a.rev).toBe(0);
    expect(must(acc.login({ login: 'vasya', password: 'secret1' })).save).toBeNull();
    expect(must(acc.top({}))).toEqual([]);
    expect(acc.push({ token: a.token, baseRev: 0, save: 'x'.repeat(600 * 1024) })).toMatchObject({ ok: false });
  });

  it('после пяти промахов логин отдыхает минуту', () => {
    let now = 1_000;
    const acc = new Accounts(memoryAccountStore(), { now: () => now });
    must(acc.register({ login: 'vasya', password: 'secret1' }));
    for (let i = 0; i < 5; i++) expect(acc.login({ login: 'vasya', password: 'мимо' })).toMatchObject({ reason: 'Логин или пароль не подходят' });
    expect(acc.login({ login: 'vasya', password: 'secret1' })).toMatchObject({ ok: false, reason: expect.stringContaining('Слишком много') });
    now += 61_000;
    expect(acc.login({ login: 'vasya', password: 'secret1' })).toMatchObject({ ok: true });
  });

  it('на диске нет ни пароля, ни токена; после перезапуска всё на месте', () => {
    const dir = mkdtempSync(join(tmpdir(), 'acc-'));
    try {
      const store = fileAccountStore(dir);
      const s = must(new Accounts(store).register({ login: 'vasya', password: 'secret1', save: SAVE }));
      store.flush();
      const disk = readFileSync(join(dir, 'accounts.json'), 'utf8');
      expect(disk).not.toContain('secret1');
      expect(disk).not.toContain(s.token);
      const again = new Accounts(fileAccountStore(dir));
      expect(must(again.pull({ token: s.token }))).toEqual({ rev: 1, save: SAVE });
      expect(must(again.login({ login: 'vasya', password: 'secret1' })).save).toBe(SAVE);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('учётки по сети', () => {
  const servers: { close(): Promise<void> }[] = [];
  afterEach(async () => {
    while (servers.length) await servers.pop()!.close();
  });

  it('работают без auth.hello и не открывают остальное', async () => {
    const server = createGameServer({ store: memoryStore(), log: () => {} });
    servers.push(server);
    await new Promise<void>((resolve) => server.http.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.http.address() as { port: number }).port;
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    let id = 0;
    const call = (method: string, params: unknown) =>
      new Promise<Record<string, unknown>>((resolve) => {
        ws.once('message', (raw) => resolve(JSON.parse(raw.toString()) as Record<string, unknown>));
        ws.send(JSON.stringify({ id: ++id, method, params }));
      });
    const big = JSON.stringify({ state: 'я'.repeat(100_000) });
    expect(await call('account.register', { login: 'vasya', password: 'secret1', save: big, summary: { name: 'Вася', level: 2, rating: 10 } })).toMatchObject({ ok: true, result: { login: 'vasya', rev: 1 } });
    expect(await call('account.login', { login: 'vasya', password: 'secret1' })).toMatchObject({ ok: true, result: { save: big } });
    expect(await call('account.top', {})).toMatchObject({ ok: true, result: [{ name: 'Вася', level: 2 }] });
    expect(await call('chat.send', { channel: 'tavern', text: 'эй' })).toMatchObject({ ok: false, reason: 'Сначала войди' });
    const health = (await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as { accounts: number };
    expect(health.accounts).toBe(1);
    ws.close();
  });
});
