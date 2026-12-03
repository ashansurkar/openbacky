import { Database } from 'bun:sqlite';

const [source, destination] = process.argv.slice(2);
if (!source || !destination) throw new Error('Usage: bun scripts/prepare-d1-restore.ts <D1 export.sql> <restore.sql>');
const identifier = (name: string) => '"' + name.replaceAll('"', '""') + '"';
const quote = (value: unknown) => value === null ? 'NULL' : typeof value === 'number' || typeof value === 'bigint' ? String(value) : value instanceof Uint8Array ? `X'${Buffer.from(value).toString('hex')}'` : `'${String(value).replaceAll("'", "''")}'`;
const database = new Database(':memory:');
try {
  database.exec('PRAGMA foreign_keys=OFF');
  const exported = await Bun.file(source).text();
  // An export's foreign_keys pragma has no effect inside this local transaction;
  // leave SQL literals untouched and validate every reference after loading.
  database.transaction(() => database.exec(exported))();
  const objects = database.query("SELECT name,type,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string; type: string; sql: string }[];
  const tables = objects.filter(object => object.type === 'table');
  if (!tables.some(table => table.name === 'households') || !tables.some(table => table.name === 'entries')) throw new Error('D1 export does not contain the households and entries tables.');
  if (database.query<{ quick_check: string }, []>('PRAGMA quick_check').get()?.quick_check !== 'ok' || database.query('PRAGMA foreign_key_check').all().length) throw new Error('D1 export contains invalid database references or integrity errors.');

  // Discover dependencies so later migrations cannot silently lose table data.
  const remaining = new Map(tables.map(table => [table.name, table]));
  const ordered: typeof tables = [];
  while (remaining.size) {
    const ready = [...remaining.values()].filter(table => {
      const parents = database.query(`PRAGMA foreign_key_list(${identifier(table.name)})`).all() as { table: string }[];
      return parents.every(parent => parent.table === table.name || !remaining.has(parent.table));
    });
    if (!ready.length) throw new Error('D1 export contains cyclic table dependencies.');
    for (const table of ready) { ordered.push(table); remaining.delete(table.name); }
  }
  const rows = (table: string) => {
    const columns = database.query(`PRAGMA table_info(${identifier(table)})`).all() as { name: string }[];
    if (!columns.length) return [];
    let records = database.query(`SELECT * FROM ${identifier(table)}`).all() as Record<string, unknown>[];
    if (table === 'entries') {
      const pending = new Map(records.map(row => [String(row.id), row])); records = [];
      while (pending.size) {
        const ready = [...pending.values()].filter(row => row.parent === null || !pending.has(String(row.parent)));
        if (!ready.length) throw new Error('Entry hierarchy contains a cycle.');
        for (const row of ready) { records.push(row); pending.delete(String(row.id)); }
      }
    }
    return records.map(row => `INSERT INTO ${identifier(table)} (${columns.map(column => identifier(column.name)).join(',')}) VALUES(${columns.map(column => quote(row[column.name])).join(',')});`);
  };
  const data = ordered.flatMap(table => rows(table.name));
  const sequence = rows('sqlite_sequence');
  // Restore triggers after data to avoid replaying notification/index side effects.
  const remainder = objects.filter(object => object.type !== 'table').map(object => object.sql + ';');
  const output = ['PRAGMA defer_foreign_keys=TRUE;', ...tables.map(table => table.sql + ';'), ...data, ...(sequence.length ? ['DELETE FROM sqlite_sequence;'] : []), ...sequence, ...remainder, ''].join('\n');
  await Bun.write(destination, output);
  console.log(JSON.stringify({ tables: tables.length, statements: data.length + sequence.length + remainder.length }));
} finally { database.close(); }
