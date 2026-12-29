import type { Migration } from "./runner.js";
import { starsMigration } from "./001-stars.js";
import { boardsMigration } from "./002-boards.js";
import { indexesMigration } from "./003-indexes.js";
import { assetsMigration } from "./004-assets.js";
import { taglineMigration } from "./005-taglines.js";
import { jobsMigration } from "./006-jobs.js";
import { canonicalUrlsMigration } from "./007-canonical-urls.js";
import { enrichmentBackfillMigration } from "./008-enrichment-backfill.js";
import { saveIntentInboxMigration } from "./009-save-intent-inbox.js";
import { hybridSearchMigration } from "./010-hybrid-search.js";
import { embeddingJobsMigration } from "./011-embedding-jobs.js";
import { accountDeletionsMigration } from "./012-account-deletions.js";
import { conversationsMigration } from "./013-conversations.js";
import { echoDismissalsMigration } from "./014-echo-dismissals.js";
import { revisitMigration } from "./015-revisit.js";
import { trailsMigration } from "./016-trails.js";

export const migrations: Migration[] = [starsMigration, boardsMigration, indexesMigration, assetsMigration, taglineMigration, jobsMigration, canonicalUrlsMigration, enrichmentBackfillMigration, saveIntentInboxMigration, hybridSearchMigration, embeddingJobsMigration, accountDeletionsMigration, conversationsMigration, echoDismissalsMigration, revisitMigration, trailsMigration];
