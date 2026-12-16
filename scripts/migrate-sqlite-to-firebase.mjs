import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const target = '/nola_private_data/v1.json';
const maxWriteBytes = 256 * 1024 * 1024;
const sqlIdentifier = name => '"' + name.replaceAll('"', '""') + '"';
const safeName = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function readSnapshot(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('BEGIN');
    if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') {
      throw new Error('SQLite integrity check failed.');
    }
    if (db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('SQLite contains broken foreign key references.');
    }
    const tables = Object.create(null);
    for (const { name } of db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name").all()) {
      if (!safeName.test(name)) throw new Error('Unsupported SQLite table name.');
      const tableName = sqlIdentifier(name);
      const columns = db.prepare('PRAGMA table_info(' + tableName + ')').all();
      if (columns.some(column => !safeName.test(column.name))) {
        throw new Error('Unsupported column name in ' + name);
      }
      const primaryKey = columns.filter(column => column.pk)
        .sort((a, b) => a.pk - b.pk).map(column => column.name);
      if (!primaryKey.length) throw new Error('Table has no primary key: ' + name);
      const rows = Object.create(null);
      const statement = db.prepare('SELECT * FROM ' + tableName);
      statement.setReadBigInts(true);
      let rowCount = 0;
      for (const row of statement.iterate()) {
        const record = Object.create(null);
        for (const [key, value] of Object.entries(row)) {
          // RTDB interprets null as an absent field. Column metadata preserves its meaning.
          if (value === null) continue;
          if (typeof value === 'bigint' && !Number.isSafeInteger(Number(value))) {
            throw new Error('Integer outside the JSON safe range in ' + name);
          }
          if (typeof value !== 'string' && typeof value !== 'bigint' && !Number.isFinite(value)) {
            throw new Error('Unsupported SQLite value in ' + name);
          }
          record[key] = typeof value === 'bigint' ? Number(value) : value;
        }
        if (primaryKey.some(key => row[key] === null)) {
          throw new Error('Null primary key in ' + name);
        }
        const key = 'k_' + Buffer.from(JSON.stringify(primaryKey.map(column => record[column]))).toString('base64url');
        if (key.length > 768) throw new Error('Primary key exceeds RTDB key limit in ' + name);
        rows[key] = record;
        rowCount++;
      }
      tables[name] = { columns: columns.map(column => column.name), primaryKey, rowCount };
      if (rowCount) tables[name].rows = rows;
    }
    if (!Object.keys(tables).length) throw new Error('SQLite contains no application tables.');
    return { schemaVersion: 1, tables };
  } finally {
    db.close();
  }
}

function checksum(value) {
  const canonical = JSON.stringify(value, (_, item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
  return createHash('sha256').update(canonical).digest('hex');
}

async function upload(snapshot, digest, body) {
  const url = new URL(process.env.FIREBASE_DATABASE_URL || 'https://missing.invalid');
  if (url.protocol !== 'https:' || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)?\.(?:firebaseio\.com|firebasedatabase\.app)$/.test(url.hostname)
      || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Set FIREBASE_DATABASE_URL to the HTTPS root of your Firebase RTDB instance.');
  }
  const token = process.env.FIREBASE_DATABASE_ACCESS_TOKEN?.trim();
  const secret = process.env.FIREBASE_DATABASE_SECRET?.trim();
  if (!token && !secret) throw new Error('Firebase credentials are missing.');
  url.pathname = target;
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  if (!token) url.searchParams.set('auth', secret);
  const request = (options = {}) => fetch(url, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(120000),
    headers: { ...headers, ...options.headers },
  });

  const existing = await request({ headers: { 'X-Firebase-ETag': 'true' } });
  if (!existing.ok) throw new Error('Firebase preflight returned HTTP ' + existing.status);
  const etag = existing.headers.get('etag');
  const previous = await existing.json();
  if (previous !== null && checksum(previous) !== digest) {
    throw new Error('Destination already contains different data. No rows were overwritten.');
  }
  let concurrentWrite = false;
  if (previous === null) {
    if (!etag) throw new Error('Firebase did not return an ETag for the destination.');
    const response = await request({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': etag },
      body,
    });
    await response.body?.cancel();
    concurrentWrite = response.status === 412;
    if (!response.ok && !concurrentWrite) throw new Error('Firebase write returned HTTP ' + response.status);
  }

  const verification = await request();
  if (!verification.ok) throw new Error('Firebase verification returned HTTP ' + verification.status);
  const actual = await verification.json();
  if (checksum(actual) !== digest) {
    throw new Error(concurrentWrite
      ? 'Destination already contains different data. No rows were overwritten.'
      : 'Firebase readback differs from the SQLite snapshot.');
  }
  console.log(`Verified ${Object.keys(snapshot.tables).length} tables at ${target.slice(0, -5)}.`);
}

try {
  const { values } = parseArgs({ options: {
    source: { type: 'string', default: process.env.NOLA_DB_PATH || 'data/nola.db' },
    apply: { type: 'boolean', default: false },
  } });
  const snapshot = readSnapshot(values.source);
  const body = JSON.stringify(snapshot);
  const bytes = Buffer.byteLength(body);
  if (bytes > maxWriteBytes) throw new Error('Snapshot exceeds the RTDB single REST write limit.');
  const digest = checksum(snapshot);
  console.table(Object.entries(snapshot.tables).map(([table, data]) => ({ table, rows: data.rowCount })));
  console.log(`${bytes} bytes · SHA-256 ${digest}`);
  if (values.apply) await upload(snapshot, digest, body);
  else console.log('Dry run. No data uploaded.');
} catch (error) {
  // Do not print Firebase response bodies, URLs with credentials, or row data.
  console.error(error instanceof Error ? error.message : 'Migration failed.');
  process.exitCode = 1;
}
