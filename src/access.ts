import type { Access } from "./config.js";

export function isSameAccess(one: Access, two: Access): boolean {
  if (one.kind !== "jwt" || two.kind !== "jwt") return one.kind === two.kind;
  return (
    one.jwksUrl === two.jwksUrl &&
    one.issuer === two.issuer &&
    one.audience === two.audience &&
    one.algorithms.toSorted().join() === two.algorithms.toSorted().join()
  );
}
