import type { ComponentModule } from "@sdsim/engine";
import { apiServer } from "./api-server/index.ts";
import { cache, cacheHitRatio } from "./cache/index.ts";
import { client } from "./client/index.ts";
import { db } from "./db/index.ts";
import { service } from "./service/index.ts";

export { apiServer, cache, cacheHitRatio, client, db, service };

/** The curated list the contract catalog is generated from (ADR 0003 #1). */
export const curated: readonly ComponentModule[] = [client, db, service, apiServer, cache];
