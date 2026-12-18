import type { Migration } from "./runner.js";
import { starsMigration } from "./001-stars.js";
import { boardsMigration } from "./002-boards.js";
import { indexesMigration } from "./003-indexes.js";
import { assetsMigration } from "./004-assets.js";

export const migrations: Migration[] = [starsMigration, boardsMigration, indexesMigration, assetsMigration];
