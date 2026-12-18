/**
 * The part of Bun's `bun:sqlite` API that routstrd and its dependencies use,
 * on top of Node's built-in `node:sqlite`.
 *
 * Bun resolves `bun:sqlite` itself. The Node build (`build:node`) and the Node
 * test hooks map `bun:sqlite` to this module, so the code that imports it
 * (ours, the SDK's Bun entry, `@cashu/coco-sqlite-bun`, `applesauce-sqlite/bun`)
 * runs unchanged on Node, without a native SQLite module.
 */
import { DatabaseSync, type StatementSync } from "node:sqlite";

type Bindable = string | number | bigint | boolean | null | undefined | Uint8Array;
type SqlValue = string | number | bigint | null | Uint8Array;
type Params = unknown[];

export interface Changes {
  changes: number;
  lastInsertRowid: number | bigint;
}

function bindValue(value: unknown): SqlValue {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value as SqlValue;
}

/** Bun takes the parameters as arguments, or one object of named ones. */
function bindParams(params: Params): unknown[] {
  if (params.length === 1) {
    const only = params[0];
    if (
      only !== null &&
      typeof only === "object" &&
      !(only instanceof Uint8Array) &&
      !Array.isArray(only)
    ) {
      const named: Record<string, SqlValue> = {};
      for (const [key, value] of Object.entries(only as Record<string, Bindable>)) {
        named[key] = bindValue(value);
      }
      return [named];
    }
    if (Array.isArray(only)) return only.map(bindValue);
  }
  return params.map(bindValue);
}

function toChanges(result: { changes: number | bigint; lastInsertRowid: number | bigint }): Changes {
  return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
}

export class Statement<Row = unknown, P extends Params = any[]> {
  constructor(private readonly statement: StatementSync) {}

  all(...params: P): Row[] {
    return this.statement.all(...(bindParams(params) as [])) as Row[];
  }

  /** Bun answers null, not undefined, when there is no row. */
  get(...params: P): Row | null {
    return (this.statement.get(...(bindParams(params) as [])) as Row | undefined) ?? null;
  }

  run(...params: P): Changes {
    return toChanges(this.statement.run(...(bindParams(params) as [])));
  }

  values(...params: P): unknown[][] {
    return this.all(...params).map((row) => Object.values(row as object));
  }

  *iterate(...params: P): IterableIterator<Row> {
    yield* this.statement.iterate(...(bindParams(params) as [])) as IterableIterator<Row>;
  }

  finalize(): void {}
}

type Transaction<A extends unknown[], R> = ((...args: A) => R) & {
  deferred: (...args: A) => R;
  immediate: (...args: A) => R;
  exclusive: (...args: A) => R;
};

export class Database {
  readonly filename: string;
  private readonly db: DatabaseSync;
  private readonly cache = new Map<string, Statement<any, any>>();
  private savepoints = 0;

  constructor(
    filename = ":memory:",
    options: { readonly?: boolean; create?: boolean; readwrite?: boolean } | number = {},
  ) {
    this.filename = filename;
    const readOnly = typeof options === "object" && options.readonly === true;
    this.db = new DatabaseSync(filename, { readOnly });
  }

  get inTransaction(): boolean {
    return this.db.isTransaction;
  }

  prepare<Row = unknown, P extends Params = any[]>(sql: string): Statement<Row, P> {
    return new Statement<Row, P>(this.db.prepare(sql));
  }

  /** Like `prepare`, but cached per SQL text, as in Bun. */
  query<Row = unknown, P extends Params = any[]>(sql: string): Statement<Row, P> {
    let statement = this.cache.get(sql);
    if (!statement) {
      statement = this.prepare(sql);
      this.cache.set(sql, statement);
    }
    return statement as Statement<Row, P>;
  }

  /** Several statements without parameters, or one with them. */
  run(sql: string, ...params: Params): Changes {
    if (params.length === 0) {
      this.db.exec(sql);
      return { changes: 0, lastInsertRowid: 0 };
    }
    return this.prepare(sql).run(...params);
  }

  exec(sql: string, ...params: Params): Changes {
    return this.run(sql, ...params);
  }

  /** As in Bun and better-sqlite3: nested calls become savepoints. */
  transaction<A extends unknown[], R>(fn: (...args: A) => R): Transaction<A, R> {
    const wrap = (begin: string) => (...args: A): R => {
      const nested = this.db.isTransaction;
      const savepoint = `routstrd_sp_${++this.savepoints}`;
      this.db.exec(nested ? `SAVEPOINT ${savepoint}` : begin);
      try {
        const result = fn(...args);
        this.db.exec(nested ? `RELEASE ${savepoint}` : "COMMIT");
        return result;
      } catch (error) {
        if (nested) {
          this.db.exec(`ROLLBACK TO ${savepoint}`);
          this.db.exec(`RELEASE ${savepoint}`);
        } else if (this.db.isTransaction) {
          this.db.exec("ROLLBACK");
        }
        throw error;
      }
    };
    return Object.assign(wrap("BEGIN"), {
      deferred: wrap("BEGIN DEFERRED"),
      immediate: wrap("BEGIN IMMEDIATE"),
      exclusive: wrap("BEGIN EXCLUSIVE"),
    });
  }

  close(): void {
    this.cache.clear();
    if (this.db.isOpen) this.db.close();
  }

  [Symbol.dispose](): void {
    this.close();
  }
}

export default Database;
