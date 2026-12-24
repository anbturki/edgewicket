const KEY_PREFIX = "ewk_";
const KEY_BYTES = 32;
const KEY_SHAPE = new RegExp(`^${KEY_PREFIX}[0-9a-f]{${KEY_BYTES * 2}}$`);
const HASH_SHAPE = /^[0-9a-f]{64}$/;

export interface KeyRecord extends Record<string, string> {
  readonly id: string;
  readonly name: string;
  readonly created_at: string;
}

function hexOf(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/** Control and invisible characters, which could change what a terminal shows. */
export const UNPRINTABLE = /\p{C}/gu;

export function newKey(): string {
  return `${KEY_PREFIX}${hexOf(crypto.getRandomValues(new Uint8Array(KEY_BYTES)))}`;
}

export const isKey = (text: string): boolean => KEY_SHAPE.test(text);
export const isKeyHash = (text: string): boolean => HASH_SHAPE.test(text);

/** A key is 256 random bits, so a plain SHA-256 cannot be guessed back. */
export async function hashOfKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  return hexOf(new Uint8Array(digest));
}
