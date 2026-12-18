import type { Migration } from "./runner.js";
import { starsMigration } from "./001-stars.js";

export const migrations: Migration[] = [starsMigration];
