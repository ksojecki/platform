import { assert, expect, test } from 'vitest';
import { ensureProjectDatabase } from './prepare-project-database.ts';

function postgresError(code: string, message = 'private connection detail'): Error {
  return Object.assign(new Error(message), { code });
}

test('accepts an existing database without requiring maintenance access', async () => {
  const calls: string[] = [];
  await ensureProjectDatabase(
    'postgres://user:secret@db.example/existing?sslmode=require',
    (options) => ({
      async connect() {
        calls.push(`connect:${new URL(options.connectionString).pathname}`);
      },
      async end() {
        calls.push('end');
      },
      async query(sql) {
        calls.push(sql);
      },
    }),
  );
  assert.deepEqual(calls, ['connect:/existing', 'end']);
});

test('creates only a missing database, preserves URL options, and probes it afterward', async () => {
  const calls: string[] = [];
  let clientNumber = 0;
  await ensureProjectDatabase(
    'postgres://user:secret@db.example/new%22db?sslmode=require',
    (options) => {
      const number = clientNumber++;
      calls.push(`${number}:${new URL(options.connectionString).pathname}`);
      return {
        async connect() {
          if (number === 0) {
            throw postgresError('3D000');
          }
          calls.push(`connect:${number}`);
        },
        async end() {
          calls.push(`end:${number}`);
        },
        async query(sql) {
          calls.push(sql);
        },
      };
    },
  );
  assert.deepEqual(calls, [
    '0:/new%22db',
    'end:0',
    '1:/postgres',
    'connect:1',
    'CREATE DATABASE "new""db"',
    'end:1',
    '2:/new%22db',
    'connect:2',
    'end:2',
  ]);
});

test('fails safely on missing CREATEDB permission and authentication errors', async () => {
  const permission = await ensureProjectDatabase(
    'postgres://user:secret@db.example/missing',
    (options) => {
      const maintenance = new URL(options.connectionString).pathname === '/postgres';
      return {
        async connect() {
          if (!maintenance) {
            throw postgresError('3D000');
          }
        },
        async end() {},
        async query() {
          throw postgresError('42501', 'secret@db.example');
        },
      };
    },
  ).catch((error: unknown) => error);
  assert.match(String(permission), /CREATEDB permission \(42501\)/);
  expect(String(permission)).not.toMatch(/secret|db\.example/);

  const authError = await ensureProjectDatabase(
    'postgres://user:secret@db.example/private',
    () => ({
      async connect() {
        throw postgresError('28P01', 'secret@db.example');
      },
      async end() {},
      async query() {},
    }),
  ).catch((error: unknown) => error);
  assert.instanceOf(authError, Error);
  assert.match(authError.message, /28P01/);
  expect(authError.message).not.toMatch(/secret|db\.example/);
});

test('rejects invalid URLs and does not hide unrelated connection failures', async () => {
  await expect(ensureProjectDatabase('postgres://user:secret@db.example/bad%xx')).rejects.toThrow(
    /valid encoded/,
  );
  await expect(
    ensureProjectDatabase('postgres://user:secret@db.example/target', () => ({
      async connect() {
        throw postgresError('ECONNREFUSED');
      },
      async end() {},
      async query() {},
    })),
  ).rejects.toThrow(/connection error/);
});
