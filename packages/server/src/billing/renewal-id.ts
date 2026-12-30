import { createHash } from "node:crypto";
/** One bank order per paid period, stable across retries and workers. */
export const renewalOrderId = (id: string, end: Date) =>
	`dbx-${createHash("sha256").update(`${id}:${end.toISOString()}`).digest("hex").slice(0, 30)}`;
