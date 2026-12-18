import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { Database } from "./bun-sqlite";

describe("bun:sqlite on node:sqlite", () => {
  test("binds positional, array and named parameters as Bun does", () => {
    const db = new Database();
    db.run("CREATE TABLE t (a INTEGER, b); CREATE TABLE u (x)");
    expect(db.query("INSERT INTO t VALUES (?, ?)").run(1, "one")).toEqual({ changes: 1, lastInsertRowid: 1 });
    db.run("INSERT INTO t VALUES (?, ?)", 2, "two");
    db.prepare("INSERT INTO t VALUES (?, ?)").run([3, true]);
    expect(db.query("SELECT b FROM t WHERE a = $a").get({ $a: 2 })).toEqual({ b: "two" });
    expect(db.query("SELECT b FROM t WHERE a = ?").get(3)).toEqual({ b: 1 });
    expect(db.query("SELECT a FROM t WHERE a = ?").get(9)).toBeNull();
    expect(db.query("SELECT a, b FROM t ORDER BY a").values()).toEqual([[1, "one"], [2, "two"], [3, 1]]);
    expect([...db.query("SELECT a FROM t ORDER BY a").iterate()].map((row: any) => row.a)).toEqual([1, 2, 3]);
    db.close();
  });

  test("caches query() and not prepare()", () => {
    const db = new Database(":memory:");
    expect(db.query("SELECT 1")).toBe(db.query("SELECT 1"));
    expect(db.prepare("SELECT 1")).not.toBe(db.prepare("SELECT 1"));
    db.close();
  });

  test("commits, rolls back and nests transactions as savepoints", () => {
    const db = new Database();
    db.exec("CREATE TABLE t (a INTEGER)");
    const insert = db.query("INSERT INTO t VALUES (?)");
    const count = () => (db.query("SELECT COUNT(*) AS n FROM t").get() as { n: number }).n;

    db.transaction((n: number) => insert.run(n))(1);
    expect(count()).toBe(1);

    expect(() => db.transaction(() => { insert.run(2); throw new Error("boom"); }).immediate()).toThrow("boom");
    expect(count()).toBe(1);
    expect(db.inTransaction).toBe(false);

    db.transaction(() => {
      insert.run(3);
      expect(() => db.transaction(() => { insert.run(4); throw new Error("inner"); })()).toThrow("inner");
      expect(db.inTransaction).toBe(true);
    })();
    expect((db.query("SELECT a FROM t ORDER BY a").all() as { a: number }[]).map((r) => r.a)).toEqual([1, 3]);
    db.close();
  });

  test("opens a file read-only", () => {
    const dir = mkdtempSync(join(tmpdir(), "routstrd-bun-sqlite-"));
    try {
      const path = join(dir, "db.sqlite");
      const writer = new Database(path);
      writer.run("CREATE TABLE t (a)");
      writer.close();
      const reader = new Database(path, { readonly: true });
      expect(() => reader.run("INSERT INTO t VALUES (1)")).toThrow();
      reader.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
