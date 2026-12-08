import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { main, parsePort } from "../src/cli.js";
import { createTestDatabase, type TestDatabase } from "./db.js";

describe("test database", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it("is a Postgres 17 database without tables", async () => {
    const client = new pg.Client({ connectionString: db.url });
    await client.connect();
    try {
      const version = await client.query<{ server_version_num: string }>("SHOW server_version_num");
      expect(version.rows[0]?.server_version_num).toMatch(/^17\d{4}$/);
      const tables = await client.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
      );
      expect(tables.rows).toEqual([]);
    } finally {
      await client.end();
    }
  });
});

describe("app", () => {
  it("answers /healthz with 200 {status: ok}", async () => {
    const app = buildApp();
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.json()).toEqual({ status: "ok" });
    await app.close();
  });
});

describe("cli", () => {
  it("defaults PORT to 8080 and rejects invalid ports", () => {
    expect(parsePort(undefined)).toBe(8080);
    expect(parsePort("9000")).toBe(9000);
    expect(() => parsePort("abc")).toThrow(/invalid PORT/);
    expect(() => parsePort("70000")).toThrow(/invalid PORT/);
  });

  it("exits non-zero for stub and unknown commands", async () => {
    expect(await main(["migrate"])).toBe(1);
    expect(await main(["seed", "--if-empty"])).toBe(1);
    expect(await main([])).toBe(2);
    expect(await main(["bogus"])).toBe(2);
  });
});
