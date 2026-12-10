#!/usr/bin/env node
// READ-ONLY. Compares the tables in Chitti's PostgreSQL database with the tables the app describes
// in src/db/schema.ts, and prints only where they differ.
//
// A workspace that started with an earlier Chitti keeps the table shapes of that time: the app's
// start-up only creates tables that do not exist yet, so a column added later is missing in older
// workspaces, and the app fails on it when it first reads or writes it. That is how a workspace
// once came up empty. The check prints names, types and counts, never a value.
//
//   node scripts/db-schema-check.mjs [app directory]      (default: the current directory)
//
// scripts/vps-diagnose.sh sends this file to the server and runs it there with the app's own
// node_modules and env files. It needs Node 22.18 or newer, which reads src/db/schema.ts directly.
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

// A warning that only says how Node loaded a file is noise in a diagnosis.
process.removeAllListeners("warning");

const app = path.resolve(process.argv[2] || process.cwd());
const say = (text) => console.log(text);

// Same order Next.js reads them in: a setting that is already loaded is not replaced.
for (const name of [".env.production.local", ".env.local", ".env.production", ".env"]) {
  try {
    process.loadEnvFile(path.join(app, name));
  } catch {}
}

const url = (process.env.DATABASE_URL || "").trim();
if (!url || url.startsWith("pglite:")) {
  say("schema check: not read, because DATABASE_URL does not point to PostgreSQL");
  process.exit(0);
}

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  say(`schema check: not read, because it needs Node 22.18 or newer and this server has ${process.versions.node}`);
  process.exit(0);
}

// Loaded from the app's own folder, so the tables compared are the ones this checkout describes.
const require = createRequire(path.join(app, "package.json"));
const { Client } = require("pg");
const { getTableColumns, getTableName, is } = require("drizzle-orm");
const { PgTable } = require("drizzle-orm/pg-core");
const schema = await import(pathToFileURL(path.join(app, "src/db/schema.ts")).href);

// Columns are compared by kind rather than by exact type name, so that an equivalent spelling
// (integer and bigint, for example) is not reported as a difference.
const KIND_OF_COLUMN = {
  PgSerial: "a number",
  PgBigSerial: "a number",
  PgSmallSerial: "a number",
  PgInteger: "a number",
  PgBigInteger: "a number",
  PgSmallInt: "a number",
  PgText: "text",
  PgVarchar: "text",
  PgChar: "text",
  PgUUID: "text",
  PgBoolean: "yes or no",
  PgTimestamp: "a date and time",
  PgTimestampString: "a date and time",
  PgJsonb: "structured data",
  PgJson: "structured data",
};
const kindOfColumn = (column) => {
  if (KIND_OF_COLUMN[column.columnType]) return KIND_OF_COLUMN[column.columnType];
  if (column.dataType === "array") return "a list";
  return "another kind of value";
};
const KIND_OF_TYPE = {
  integer: "a number",
  bigint: "a number",
  smallint: "a number",
  numeric: "a number",
  real: "a number",
  "double precision": "a number",
  text: "text",
  "character varying": "text",
  character: "text",
  uuid: "text",
  boolean: "yes or no",
  "timestamp with time zone": "a date and time",
  "timestamp without time zone": "a date and time",
  date: "a date and time",
  jsonb: "structured data",
  json: "structured data",
  ARRAY: "a list",
};

const client = new Client({ connectionString: url, connectionTimeoutMillis: 8000, statement_timeout: 20000 });
try {
  await client.connect();
} catch (err) {
  say(`schema check: could not connect to the database (${err.code || err.name})`);
  process.exit(0);
}

try {
  const columns = await client.query(
    "select table_name, column_name, data_type, is_nullable from information_schema.columns" +
      " where table_schema = 'public' order by table_name, ordinal_position",
  );
  const inDatabase = new Map();
  for (const column of columns.rows) {
    if (!inDatabase.has(column.table_name)) inDatabase.set(column.table_name, []);
    inDatabase.get(column.table_name).push(column);
  }

  const differences = [];
  const remarks = [];
  const absent = [];
  let compared = 0;
  for (const table of Object.values(schema)) {
    if (!is(table, PgTable)) continue;
    compared += 1;
    const name = getTableName(table);
    const present = inDatabase.get(name);
    if (!present) {
      absent.push(name);
      continue;
    }
    const byName = new Map(present.map((column) => [column.column_name, column]));
    for (const column of Object.values(getTableColumns(table))) {
      const found = byName.get(column.name);
      const kind = kindOfColumn(column);
      if (!found) {
        differences.push(`${name}.${column.name}: not in this database, where the app expects ${kind}`);
        continue;
      }
      if (KIND_OF_TYPE[found.data_type] !== kind) {
        differences.push(`${name}.${column.name}: the app expects ${kind}, the database has ${KIND_OF_TYPE[found.data_type] || found.data_type}`);
      }
      // The app reads such a column as always having a value. It is only asked about when the
      // database does not insist on one; where it does, there cannot be an empty row.
      if (column.notNull && found.is_nullable === "YES") {
        const empty = await client.query(`select count(*)::int as n from "${name}" where "${column.name}" is null`);
        if (empty.rows[0].n > 0) {
          differences.push(`${name}.${column.name}: ${empty.rows[0].n} rows are empty, where the app expects a value`);
        }
      }
      byName.delete(column.name);
    }
    if (byName.size > 0) {
      remarks.push(`${name}: ${byName.size} column(s) in the database that the app's tables do not describe: ${[...byName.keys()].join(", ")}`);
    }
    inDatabase.delete(name);
  }
  // The start-up can only bring a table up to date if the app's own database user owns it.
  for (const name of new Set(differences.map((line) => line.split(".")[0]))) {
    const owner = await client.query("select tableowner = current_user as own from pg_tables where schemaname = 'public' and tablename = $1", [name]);
    if (owner.rows[0] && owner.rows[0].own !== true) {
      remarks.push(`${name}: owned by another database user, so the app cannot bring it up to date by itself`);
    }
  }
  if (inDatabase.size > 0) {
    remarks.push(`tables in the database that the app's tables do not describe: ${[...inDatabase.keys()].join(", ")}`);
  }

  say(`schema check: ${compared} tables in the app compared with this database`);
  if (absent.length > 0) {
    remarks.push(`${absent.length} of them are not in this database yet; the app creates them at its next start: ${absent.join(", ")}`);
  }
  for (const line of remarks) say(`  ${line}`);
  if (differences.length === 0) {
    say("  every table has the columns the app expects: nothing is missing, different or empty");
  } else {
    say(`  ${differences.length} place(s) where the database is not what the app expects:`);
    for (const line of differences) say(`  ${line}`);
  }
} catch (err) {
  say(`schema check: the check itself failed (${err.code || err.name})`);
} finally {
  await client.end().catch(() => {});
}
