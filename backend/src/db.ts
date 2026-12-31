import mongoose from "mongoose";
import { Schema, model } from "mongoose";
import { env } from "./config/env.js";
import { intents, WHY_MAX } from "./shared/intents.js";
import { DEFAULT_REVISIT_SIZE, revisitActions, revisitReasons, revisitSizes } from "./shared/revisit.js";
import { TRAIL_DESCRIPTION_MAX, TRAIL_NOTE_MAX, TRAIL_STEPS_MAX, TRAIL_TITLE_MAX, trailVisibilities } from "./shared/trails.js";
import { colorBuckets } from "./shared/colors.js";
import { TOKEN_NAME_MAX } from "./shared/tokens.js";
import { colorIndex } from "./modules/colors/colorIndex.js";
import { contentTextIndex } from "./modules/search/textIndex.js";

export function connectDb(uri = env.MONGODB_URI) {
  return mongoose.connect(uri, { autoIndex: env.NODE_ENV !== "production" });
}

const UserSchema = new Schema({
  username: {
    type: String,
    unique: true,
    required: true,
  },
  password: {
    type: String,
    required: true,
    select: false,
  },
  sharedQuote: {
    type: String,
  },
  tokenVersion: {
    type: Number,
    default: 0,
  },
  // Accounts from before this setting have no value, which means enabled. Read it with aiFeaturesOn().
  aiFeaturesEnabled: { type: Boolean, default: true },
  // Read these with revisitSettings(), since older accounts have no values. The browser sets the time zone.
  revisitEnabled: { type: Boolean, default: true },
  revisitPerDay: { type: Number, enum: revisitSizes, default: DEFAULT_REVISIT_SIZE },
  timeZone: { type: String, default: null },
  // Set when the owner deletes the account. The delete-account job then removes the data and this document.
  deletedAt: Date,
});

const TagSchema = new Schema({
  title: {
    type: String,
    required: true,
    unique: true,
  },
  // Internal, for removing tags that no item uses any more. See utils/tags.ts.
  usedAt: Date,
  checkedAt: Date,
});

const LinkSchema = new Schema({
  hash: {
    type: String,
  },
  userId: {
    type: mongoose.Types.ObjectId,
    ref: "Users",
    unique: true,
  },
  share: {
    type: Boolean,
    req: true,
  },
});

const MetaSchema = new Schema({
  title: String, description: String, siteName: String, author: String, thumbnailUrl: String, publishedAt: Date,
}, { _id: false });
const EnrichmentSchema = new Schema({
  status: { type: String, enum: ["pending", "done", "failed", "skipped"], default: "skipped" },
  fetchedAt: Date, requestedAt: Date, error: String,
}, { _id: false });
const ContentSchema = new Schema({
  canonicalUrl: { type: String, default: "" },
  provider: { type: String, default: "" },
  meta: { type: MetaSchema, default: () => ({}) },
  enrichment: { type: EnrichmentSchema, default: () => ({ status: "skipped" }) },
  link: String,
  type: {
    type: String,
    enum: [
      "youtube",
      "twitter",
      "instagram",
      "article",
      "spotify",
      "note",
      "quote",
      "default",
      "pinterest",
      "image",
    ],
    default: "default",
  },
  title: String,
  notes: String,
  tags: [{ type: mongoose.Types.ObjectId, ref: "Tags" }],
  // Internal copy of the tag titles, because a text index cannot follow references. Tags are never renamed.
  tagNames: { type: [String], default: undefined },
  userId: {
    type: mongoose.Types.ObjectId,
    ref: "Users",
  },
  imageUrl: String,
  imagePublicId: String,
  imageResourceType: String,
  imageWidth: { type: Number, default: null },
  imageHeight: { type: Number, default: null },
  // SHA-256 of the image as it was saved, to notice the same image again. Internal. Images from before this have none.
  imageHash: String,
  // The address an image was copied from. Pasted image data has no address, only the kind.
  sourceUrl: { type: String, default: null },
  sourceKind: { type: String, enum: ["pasted-image", null], default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  sharing: {
    type: String,
    enum: ["public", "private"],
  },
  intent: { type: String, enum: [...intents, null], default: null },
  why: { type: String, trim: true, maxlength: WHY_MAX, default: null },
  // Null means the item is still waiting in the Inbox.
  triagedAt: { type: Date, default: null },
  lastOpenedAt: { type: Date, default: null },
  openCount: { type: Number, default: 0 },
  // Internal: when openCount last went up. Repeat opens move lastOpenedAt but not this.
  openCountedAt: { type: Date, default: null },
  // What the owner decided in Revisit. See modules/revisit/actions.ts.
  revisitDoneAt: { type: Date, default: null },
  revisitSnoozeCount: { type: Number, default: null },
  nextRevisitAt: { type: Date, default: null },
  lastRevisitShownAt: { type: Date, default: null },
  // Set by "Let go". Archived items stay out of the Library, the Inbox and Echoes, but can still be searched.
  archivedAt: { type: Date, default: null },
  // The colors of the item's image, largest first, set by the extract-colors job. See docs/COLOR_SEARCH.md.
  palette: [new Schema({ hex: { type: String, required: true }, lab: { type: [Number], required: true }, weight: { type: Number, required: true } }, { _id: false })],
  colorBuckets: [{ type: String, enum: colorBuckets }],
  // "none" means there is no image to read.
  paletteStatus: { type: String, enum: ["pending", "done", "failed", "none"], default: "none" },
  paletteSource: { type: String, enum: ["thumbnail", "upload", null], default: null },
}, { timestamps: true, minimize: false });
ContentSchema.index(contentTextIndex.key, { name: contentTextIndex.name, weights: contentTextIndex.weights });
ContentSchema.index(colorIndex.key, { name: colorIndex.name });

// Derived data, kept out of content documents and responses. Rebuilt from content at any time.
const EmbeddingSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
  contentId: { type: Schema.Types.ObjectId, ref: "Content", required: true },
  model: { type: String, required: true },
  dims: { type: Number, required: true },
  vector: { type: Buffer, required: true }, // Little-endian float32, unit length.
  inputHash: { type: String, required: true },
}, { timestamps: { createdAt: false, updatedAt: true } });
EmbeddingSchema.index({ contentId: 1 }, { name: "embeddings_content", unique: true });
EmbeddingSchema.index({ userId: 1 }, { name: "embeddings_owner" });

// Answers from Ask. Citations keep only the item's ID, so its current details are looked up when read.
const CONVERSATION_TTL_SECONDS = 30 * 24 * 60 * 60;
const ConversationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
  title: { type: String, required: true },
  messages: [new Schema({
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
    citations: [new Schema({ n: { type: Number, required: true }, itemId: { type: Schema.Types.ObjectId, ref: "Content", required: true }, quote: String }, { _id: false })],
    confidence: { type: String, enum: ["high", "partial", "none"] }, // Answers only.
  }, { _id: false })],
}, { timestamps: true });
ConversationSchema.index({ userId: 1, updatedAt: -1 }, { name: "conversations_owner_recent" });
// Counted from the last message, so a conversation in use does not disappear.
ConversationSchema.index({ updatedAt: 1 }, { name: "conversations_ttl", expireAfterSeconds: CONVERSATION_TTL_SECONDS });

// Pairs of items the owner marked as not related. The lower ID is always "a", so a pair has one record.
const EchoDismissalSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
  a: { type: Schema.Types.ObjectId, ref: "Content", required: true },
  b: { type: Schema.Types.ObjectId, ref: "Content", required: true },
  createdAt: { type: Date, required: true },
}, { versionKey: false });
EchoDismissalSchema.index({ userId: 1, a: 1, b: 1 }, { name: "echo_dismissals_pair", unique: true });

// One user's Revisit list for one of their local days, kept so that it stays the same all day.
const REVISIT_DAY_TTL_SECONDS = 7 * 24 * 60 * 60;
const RevisitDaySchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
  date: { type: String, required: true },
  entries: [new Schema({
    contentId: { type: Schema.Types.ObjectId, ref: "Content", required: true },
    reasonCode: { type: String, enum: revisitReasons, required: true },
    reasonText: { type: String, required: true },
    // The other item named in the reason, so that its title can be removed with it.
    relatedId: { type: Schema.Types.ObjectId, ref: "Content", default: null },
    // The decision made about the item, and its fields from before the list, which undo puts back.
    action: { type: String, enum: [...revisitActions, null], default: null },
    actedAt: { type: Date, default: null },
    before: { type: new Schema({ revisitSnoozeCount: { type: Number, default: null }, nextRevisitAt: { type: Date, default: null } }, { _id: false }), default: () => ({}) },
  }, { _id: false })],
  createdAt: { type: Date, required: true },
}, { versionKey: false });
RevisitDaySchema.index({ userId: 1, date: 1 }, { name: "revisit_days_owner_date", unique: true });
RevisitDaySchema.index({ createdAt: 1 }, { name: "revisit_days_ttl", expireAfterSeconds: REVISIT_DAY_TTL_SECONDS });

// An ordered list of the owner's items with notes. The slug is the public link, and works only while the trail is public.
const TrailSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
  title: { type: String, required: true, maxlength: TRAIL_TITLE_MAX },
  description: { type: String, default: "", maxlength: TRAIL_DESCRIPTION_MAX },
  slug: { type: String, required: true },
  visibility: { type: String, enum: trailVisibilities, default: "private" },
  steps: {
    type: [new Schema({
      contentId: { type: Schema.Types.ObjectId, ref: "Content", required: true },
      note: { type: String, default: "", maxlength: TRAIL_NOTE_MAX },
    }, { _id: false })],
    validate: (steps: unknown[]) => steps.length <= TRAIL_STEPS_MAX,
  },
  publishedAt: { type: Date, default: null }, // Null while private.
}, { timestamps: true });
TrailSchema.index({ userId: 1, updatedAt: -1 }, { name: "trails_owner_recent" });
TrailSchema.index({ slug: 1 }, { name: "trails_slug", unique: true });

// Lets other apps use the MCP endpoint for their owner. Only a hash is stored, so the token itself cannot be shown again.
const PersonalTokenSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
  name: { type: String, required: true, maxlength: TOKEN_NAME_MAX },
  tokenHash: { type: String, required: true, select: false },
  prefix: { type: String, required: true },
  // The owner's tokenVersion when it was created. A token from before a password change no longer matches.
  tokenVersion: { type: Number, default: 0 },
  scopes: { type: [{ type: String, enum: ["read", "write"] }], required: true },
  createdAt: { type: Date, required: true },
  lastUsedAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null }, // Null means it never expires.
  revokedAt: { type: Date, default: null },
}, { versionKey: false });
PersonalTokenSchema.index({ tokenHash: 1 }, { name: "personal_tokens_hash", unique: true });
PersonalTokenSchema.index({ userId: 1 }, { name: "personal_tokens_owner" });

const StarredSchema = new mongoose.Schema({
  contentId: {
    type: mongoose.Types.ObjectId,
    ref: "Content",
  },
  userId: {
    type: mongoose.Types.ObjectId,
    ref: "Users",
  },
});

const CommentSchema = new Schema({
  comment: {
    type: String,
  },
  userId: {
    type: mongoose.Types.ObjectId,
    ref: "Users",
  },
  shareId: {
    type: String,
    ref: "Links",
  },
  createdAt: { type: Date, default: Date.now },
});

const UserModel = model("Users", UserSchema);
const JobSchema = new Schema({
  type: { type: String, required: true },
  payload: { type: Schema.Types.Mixed, required: true },
  status: { type: String, enum: ["queued", "running", "done", "failed"], default: "queued" },
  runAt: { type: Date, default: Date.now },
  attempts: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 5 },
  lockedUntil: { type: Date, default: null },
  leaseId: String,
  lastError: { type: String, default: null },
  dedupeKey: String,
}, { timestamps: true, minimize: false });
JobSchema.index({ status: 1, runAt: 1 }, { name: "jobs_due" });
JobSchema.index({ lockedUntil: 1 }, { name: "jobs_lease" });
JobSchema.index({ dedupeKey: 1 }, { name: "jobs_dedupe", unique: true, sparse: true });
JobSchema.index({ updatedAt: 1 }, { name: "jobs_done_ttl", expireAfterSeconds: 604800, partialFilterExpression: { status: "done" } });
// Images Cloudinary failed to delete. The ID is "<resource type>:<public ID>", so an asset is recorded once.
const AssetDeletionSchema = new Schema({
  _id: { type: String, required: true },
  publicId: { type: String, required: true },
  resourceType: { type: String, required: true },
  status: { type: String, enum: ["pending", "failed"], required: true },
  attempts: { type: Number, required: true },
  firstFailedAt: { type: Date, required: true },
  nextAttemptAt: { type: Date, required: true },
});
const AssetDeletionModel = model("AssetDeletion", AssetDeletionSchema, "pending_asset_deletions");
// Which accounts were deleted, so that restoring a backup does not bring them back. Nothing else about the user.
// Kept longer than backups are.
const AccountDeletionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true },
  deletedAt: { type: Date, required: true },
}, { versionKey: false });
AccountDeletionSchema.index({ deletedAt: 1 }, { name: "account_deletions_ttl", expireAfterSeconds: 60 * 86400 });
const AccountDeletionModel = model("AccountDeletion", AccountDeletionSchema, "account_deletions");
const JobModel = model("Job", JobSchema, "jobs");
const TagModel = model("Tags", TagSchema);
const LinkModel = model("Links", LinkSchema);
const ContentModel = model("Content", ContentSchema);
const EmbeddingModel = model("Embedding", EmbeddingSchema, "embeddings");
const ConversationModel = model("Conversation", ConversationSchema, "conversations");
const EchoDismissalModel = model("EchoDismissal", EchoDismissalSchema, "echo_dismissals");
const RevisitDayModel = model("RevisitDay", RevisitDaySchema, "revisit_days");
const TrailModel = model("Trail", TrailSchema, "trails");
const PersonalTokenModel = model("PersonalToken", PersonalTokenSchema, "personal_tokens");
const StarModel = model("Starred", StarredSchema);
const CommentModel = model("Comment", CommentSchema);

export {
  AccountDeletionModel,
  AssetDeletionModel,
  JobModel,
  UserModel,
  ContentModel,
  EmbeddingModel,
  ConversationModel,
  EchoDismissalModel,
  RevisitDayModel,
  TrailModel,
  PersonalTokenModel,
  LinkModel,
  TagModel,
  StarModel,
  CommentModel,
};
