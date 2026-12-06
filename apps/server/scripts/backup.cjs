'use strict';
// Online backup of the Weight Record SQLite database.
//   node scripts/backup.cjs [<src.db> [<dest.db>]]   copy src to dest, give the copy a fresh instance id
//   node scripts/backup.cjs --rotate-only <db>        only give <db> a fresh instance id (server stopped)
// The instance id tells phones that the database was restored, so they resync (see README).
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const META_INSTANCE_ID_KEY = 'instance_id'; // keep in sync with @wr/shared META_INSTANCE_ID_KEY

function rotate(file) {
  const db = new Database(file, { fileMustExist: true });
  try {
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
      META_INSTANCE_ID_KEY,
      randomUUID(),
    );
  } finally {
    db.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dataDir = process.env.DATA_DIR || '/data';
  if (args[0] === '--rotate-only') {
    if (!args[1]) throw new Error('usage: backup.cjs --rotate-only <db>');
    rotate(args[1]);
    return;
  }
  const src = args[0] || path.join(dataDir, 'weight-record.db');
  const dest = args[1] || path.join(dataDir, 'backup.db');
  const db = new Database(src, { readonly: true, fileMustExist: true });
  try {
    await db.backup(dest);
  } finally {
    db.close();
  }
  try {
    rotate(dest);
  } catch (e) {
    // Never leave a backup that still carries the old instance id.
    for (const f of [dest, dest + '-wal', dest + '-shm', dest + '-journal']) fs.rmSync(f, { force: true });
    throw e;
  }
}

main().then(
  () => console.log('ok'),
  () => {
    console.error('backup failed');
    process.exit(1);
  },
);
