// Runs the schema once at boot, same idempotent approach as hub/db.py's init(): a single
// executescript() of CREATE-TABLE-IF-NOT-EXISTS statements, no migration-history table.
// Call this once from server.ts before anything else touches the DB.
import fs from "node:fs";
import path from "node:path";
import { db } from "./db";

export function initDb() {
  const schema = fs.readFileSync(path.join(process.cwd(), "lib", "schema.sql"), "utf8");
  db.exec(schema);
  // CREATE TABLE IF NOT EXISTS never adds columns to an existing table: add new ones here.
  addColumns("tasks", {
    priority: "TEXT DEFAULT 'normal'", brief: "TEXT DEFAULT '{}'", action_id: "INTEGER",
    assigned_by: "TEXT DEFAULT ''", review_note: "TEXT DEFAULT ''", done_at: "REAL",
  });
}

function addColumns(table: string, cols: Record<string, string>) {
  const have = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
  for (const [name, def] of Object.entries(cols)) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
}
