import { DurableObject } from "cloudflare:workers";
import type { KeyRecord } from "./key-format.js";
import type { ProblemCode } from "./problem.js";

const MAX_KEYS = 1000;
type AddRefusal = Extract<ProblemCode, "too_many_keys" | "key_exists">;

/** The hashes of the gateway's API keys, in one object so that every read sees the last write. */
export class KeyStore extends DurableObject<unknown> {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    ctx.storage.sql.exec(`create table if not exists keys (
      id text primary key,
      name text not null,
      hash text not null unique,
      created_at text not null
    )`);
  }

  find(hash: string): string | null {
    const [key] = this.ctx.storage.sql
      .exec<{ id: string }>("select id from keys where hash = ?", hash)
      .toArray();
    return key?.id ?? null;
  }

  add(name: string, hash: string): KeyRecord | AddRefusal {
    const { sql } = this.ctx.storage;
    const { count } = sql
      .exec<{ count: number }>("select count(*) as count from keys")
      .one();
    if (count >= MAX_KEYS) return "too_many_keys";
    if (this.find(hash) !== null) return "key_exists";
    return sql
      .exec<KeyRecord>(
        `insert into keys (id, name, hash, created_at) values (?, ?, ?, ?)
         returning id, name, created_at`,
        crypto.randomUUID(),
        name,
        hash,
        new Date().toISOString(),
      )
      .one();
  }

  list(): KeyRecord[] {
    return this.ctx.storage.sql
      .exec<KeyRecord>(
        "select id, name, created_at from keys order by created_at desc, id",
      )
      .toArray();
  }

  revoke(id: string): boolean {
    const { sql } = this.ctx.storage;
    return (
      sql.exec("delete from keys where id = ? returning id", id).toArray()
        .length > 0
    );
  }
}
