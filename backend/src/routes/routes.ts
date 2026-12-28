import express from "express";
import type { Response } from "express";
import bcrypt from "bcrypt";
import {
  ContentModel,
  LinkModel,
  UserModel,
  TagModel,
  StarModel,
  CommentModel,
} from "../db.js";
import { AuthMiddleware } from "../middlewares/AuthMiddleware.js";
import type { CustomRequest } from "../middlewares/AuthMiddleware.js";
import mongoose from "mongoose";
import { generateBoardSlug } from "../utils/utils.js";
import { pagination } from "../utils/pagination.js";
import { readContentPage, readRecentlyOpened } from "../utils/contentPage.js";
import { requestError } from "../logger.js";
import * as z from "zod";
import upload, { imageMimeTypes } from "../middlewares/UploadFile.js";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { UploadFile } from "../utils/UploadFile.js";
import { deleteAsset } from "../utils/assets.js";
import { model } from "../config/gemini.js";
import { signToken } from "../utils/tokens.js";
import { hashPassword } from "../utils/passwords.js";
import { env } from "../config/env.js";
import { enrichmentFields, scheduleEnrichment } from "../enrichment/handler.js";
import { deleteEmbedding, scheduleEmbedding, setAiFeatures } from "../modules/search/embeddings.js";
import { aiEnabledFor, aiFeaturesOn } from "../modules/search/aiSetting.js";
import { DELETE_CONFIRMATION, requestAccountDeletion } from "../modules/account/deletion.js";
import { searchContent } from "../modules/search/service.js";
import { canonicalizeUrl, detectType, displayTitle } from "../shared/urls.js";
import { accountDeletionLimiter, aiSettingLimiter, enrichmentLimiter, lookupLimiter, openedLimiter, searchLimiter } from "../middlewares/rateLimits.js";
import { contentProjection, publicContentProjection, toContentDTO, toPublicContentDTO, type PopulatedTag } from "../utils/contentDTO.js";
import { inboxFilter, markTriaged, recordOpen } from "../utils/inbox.js";
import { intents, WHY_MAX } from "../shared/intents.js";
import { signinLimiter, signupLimiter, chatLimiter, contentLimiter, exportLimiter } from "../middlewares/rateLimits.js";


const router = express.Router();

router.get("/export", AuthMiddleware, exportLimiter, async (req: CustomRequest, res) => {
  const userId = new mongoose.Types.ObjectId(req.userId);
  const profile = await UserModel.findById(userId).select("username sharedQuote aiFeaturesEnabled -_id").lean();
  if (!profile) return res.status(401).json({ message: "User no longer exists." });
  const rows = await ContentModel.find({ userId }).sort({ createdAt: -1, _id: -1 })
    .select(contentProjection).populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean();
  const contents = rows.map(row => ({ ...toContentDTO(row), triagedAt: row.triagedAt?.toISOString() ?? null }));
  const ownedIds = new Set(contents.map(item => item._id));
  const stars = await StarModel.find({ userId }).select("contentId -_id").lean();
  const starredItemIds = [...new Set(stars.flatMap(star => {
    const id = star.contentId?.toString();
    return id && ownedIds.has(id) ? [id] : [];
  }))];
  const board = await LinkModel.findOne({ userId }).select("hash share -_id").lean();
  const exportedAt = new Date().toISOString();
  res.attachment(`archive-export-${exportedAt.slice(0, 10)}.json`).set("Cache-Control", "no-store").json({
    schemaVersion: 1, exportedAt,
    profile: { username: profile.username, sharedQuote: profile.sharedQuote ?? "", aiFeaturesEnabled: aiFeaturesOn(profile) },
    contents, starredItemIds,
    board: { enabled: board?.share === true, path: board ? "/brain/" + board.hash : null },
  });
});

router.param("contentId", (_req, _res, next, value: string) => {
  if (!mongoose.isObjectIdOrHexString(value)) {
    return next(new mongoose.Error.CastError("ObjectId", value, "contentId"));
  }
  next();
});

// Zod schemas
const taglineSchema = z.string().trim().max(120, "Board tagline must be at most 120 characters.");
const taglinePasswordMessage = "Your tagline can't be the same as your password.";
const taglinePasswordError = { error: { code: "tagline_matches_password", message: taglinePasswordMessage }, message: taglinePasswordMessage };
const authSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  sharedQuote: taglineSchema.default(""),
  aiFeaturesEnabled: z.boolean().default(true),
});

const loginSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

router.post("/signup", signupLimiter, async (req, res, next) => {
  try {
    const { username, password, sharedQuote, aiFeaturesEnabled } = authSchema.parse(req.body);
    if (sharedQuote && sharedQuote === password) return res.status(400).json(taglinePasswordError);

    const userAlreadyExists = await UserModel.findOne({ username });

    if (userAlreadyExists) {
      return res.status(400).json({ message: "The user already exists." });
    }

    const hashedPassword = await hashPassword(password);

    await UserModel.create({
      username: username,
      password: hashedPassword,
      sharedQuote,
      aiFeaturesEnabled,
    });

    res.status(201).json({ message: "Signed Up successfully." });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return next(error);
    }
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/signin", signinLimiter, async (req, res) => {
  // const JWT_SECRET = process.env.JWT_SECRET_USER;

  // if (!JWT_SECRET) {
  //   return res.status(500).json({ message: "Server configuration error" });
  // }
  try {
    const { username, password } = loginSchema.parse(req.body);

    if (!username || !password) {
      return res
        .status(400)
        .json({ message: "Username and password are required" });
    }

    const verifiedUser = await UserModel.findOne({ username: username }).select(
      "+password",
    );

    if (!verifiedUser) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const passwordMatch = await bcrypt.compare(password, verifiedUser.password);

    // Checked after the password, so the response does not reveal that the account is being deleted.
    if (!passwordMatch || verifiedUser.deletedAt) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (bcrypt.getRounds(verifiedUser.password) < env.BCRYPT_COST) {
      verifiedUser.password = await hashPassword(password);
      await verifiedUser.save();
    }

    const token = signToken(verifiedUser._id.toString(), verifiedUser.tokenVersion);

    res.status(200).json({ message: "Signed In Successfully.", token: token });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({ errors: e.issues });
    }
    res.status(500).json({ message: "Server error" });
  }
});

const intentSchema = z.enum(intents);
const contentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  type: z.enum(["youtube", "twitter", "instagram", "article", "spotify", "note", "quote", "default", "pinterest", "image"]),
  link: z.preprocess((value) => value === "" ? undefined : value,
    z.url().refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value) && !new URL(value).username && !new URL(value).password, "Link must use HTTP or HTTPS without credentials").optional()),
  notes: z.string().max(5000).optional(),
  tags: z.preprocess((value) => typeof value === "string" ? (value === "" ? [] : value.split(",")) : value,
    z.array(z.string().trim().min(1).max(40)).max(20).optional()),
  sharing: z.enum(["public", "private"]).default("private"),
  intent: z.preprocess(value => value === "" ? null : value, intentSchema.nullable().optional()),
  why: z.preprocess(value => typeof value === "string" ? value.trim() || null : value, z.string().max(WHY_MAX).nullable().optional()),
});
const captureSchema = contentSchema.extend({
  title: z.string().trim().max(200).optional(), type: contentSchema.shape.type.optional(),
  text: z.string().max(5000).optional(),
  link: contentSchema.shape.link.refine(value => !value || !/\s/.test(value.trim()), "Link must be a single URL without spaces"),
});

const lookupSchema = captureSchema.shape.link.pipe(z.string("A link is required"));
router.get("/content/lookup", AuthMiddleware, lookupLimiter, async (req: CustomRequest, res) => {
  const url = lookupSchema.parse(req.query.url);
  const rows = await ContentModel.find({ userId: new mongoose.Types.ObjectId(req.userId), canonicalUrl: canonicalizeUrl(url) })
    .sort({ createdAt: -1, _id: -1 }).limit(3).select(contentProjection).populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean();
  res.json({ matches: rows.map(toContentDTO) });
});

router.post("/content/:contentId/enrich", AuthMiddleware, enrichmentLimiter, async (req: CustomRequest, res) => {
  const content = await ContentModel.findOne({ _id: req.params.contentId as string, userId: new mongoose.Types.ObjectId(req.userId) }).select("link").lean();
  if (!content) return res.status(404).json({ message: "Content not found." });
  if (!content.link) return res.status(400).json({ message: "This item has no link to refresh." });
  await ContentModel.updateOne({ _id: content._id, link: content.link }, { $set: { enrichment: { status: "pending", requestedAt: new Date() } } });
  await scheduleEnrichment(content._id.toString());
  return res.status(202).json({ message: "Preview refresh queued." });
});

const ownedContent = (req: CustomRequest) => ({
  _id: new mongoose.Types.ObjectId(req.params.contentId as string), userId: new mongoose.Types.ObjectId(req.userId),
});
router.post("/content/:contentId/opened", AuthMiddleware, openedLimiter, async (req: CustomRequest, res) => {
  const content = await recordOpen(ownedContent(req));
  if (!content) return res.status(404).json({ message: "Content not found." });
  return res.json({ message: "Open recorded.", lastOpenedAt: content.lastOpenedAt, openCount: content.openCount });
});
router.post("/content/:contentId/triage", AuthMiddleware, async (req: CustomRequest, res) => {
  const owned = ownedContent(req);
  if (!await ContentModel.exists(owned)) return res.status(404).json({ message: "Content not found." });
  await markTriaged(owned);
  return res.json({ message: "Marked as seen." });
});
router.get("/content/inbox/count", AuthMiddleware, async (req: CustomRequest, res) => {
  res.json({ count: await ContentModel.countDocuments({ userId: new mongoose.Types.ObjectId(req.userId), ...inboxFilter() }) });
});

router.put("/user", AuthMiddleware, async (req: CustomRequest, res) => {
  const userId = req.userId;
  const username = req.body.username;

  const result = await UserModel.updateOne(
    { _id: new mongoose.Types.ObjectId(userId) },
    {
      username: username,
    },
  );

  res.status(200).json({ message: "Username updated." });
});

router.put("/user/quote", AuthMiddleware, async (req: CustomRequest, res) => {
  const userId = req.userId;
  const { sharedQuote } = z.object({ sharedQuote: taglineSchema }).parse(req.body);
  const user = await UserModel.findById(userId).select("+password").lean();
  if (!user) return res.status(404).json({ message: "User not found." });
  if (sharedQuote && await bcrypt.compare(sharedQuote, user.password)) return res.status(400).json(taglinePasswordError);

  const result = await UserModel.updateOne(
    { _id: new mongoose.Types.ObjectId(userId) },
    {
      $set: {
        sharedQuote: sharedQuote,
      },
    },
  );

  if (result.matchedCount === 0) {
    return res.status(404).json({ message: "User not found." });
  }

  res.status(200).json({ message: "Shared quote updated successfully." });
});

const accountDeletionSchema = z.object({ password: z.string().min(1), confirmation: z.string() });
router.delete("/user", AuthMiddleware, accountDeletionLimiter, async (req: CustomRequest, res) => {
  const { password, confirmation } = accountDeletionSchema.parse(req.body);
  if (confirmation !== DELETE_CONFIRMATION) {
    const message = `Type "${DELETE_CONFIRMATION}" to confirm.`;
    return res.status(400).json({ error: { code: "confirmation_mismatch", message }, message });
  }
  const user = await UserModel.findById(req.userId).select("+password").lean();
  // Not a 401: the session is still valid, and clients sign out on that status.
  if (!user || !await bcrypt.compare(password, user.password)) {
    const message = "Password is incorrect.";
    return res.status(403).json({ error: { code: "wrong_password", message }, message });
  }
  await requestAccountDeletion(user._id);
  return res.status(202).json({ message: "Your account is closed. Its data is being deleted." });
});

router.put("/user/ai-features", AuthMiddleware, aiSettingLimiter, async (req: CustomRequest, res) => {
  const { aiFeaturesEnabled } = z.object({ aiFeaturesEnabled: z.boolean() }).parse(req.body);
  await setAiFeatures(new mongoose.Types.ObjectId(req.userId), aiFeaturesEnabled);
  res.json({ aiFeaturesEnabled, message: aiFeaturesEnabled ? "AI features are on. Search by meaning will cover your saves shortly." : "AI features are off." });
});

router.post(
  "/content",
  AuthMiddleware,
  contentLimiter,
  upload.single("file"),
  async (req: CustomRequest, res: Response, next) => {
    let uploaded: Awaited<ReturnType<typeof UploadFile>> | undefined;
    try {
      const userId = req.userId;
      const capture = captureSchema.parse(req.body);
      const { link, tags, sharing, intent = null, why = null } = capture;
      const file = req.file; // the req.file here is populated my multer
      const text = capture.text ?? capture.notes ?? "";
      if (!link && !file && !capture.title && !text.trim()) throw new z.ZodError([{ code: "custom", path: ["text"], message: "Paste a link, write a note or choose an image." }]);
      const type = capture.type ?? (file ? "image" : link ? detectType(link) : "note");
      const title = capture.title || (!link && !file ? text.trimStart().split(/\r?\n/)[0]!.trim().slice(0, 80) : "");
      const notes = capture.text ?? capture.notes;
      let fileUrl = null;
      if (file) {
        const detected = await fileTypeFromBuffer(file.buffer).catch(() => undefined);
        if (type !== "image" || !detected || !imageMimeTypes.has(detected.mime)) {
          throw new multer.MulterError("LIMIT_UNEXPECTED_FILE");
        }
        uploaded = await UploadFile(file.buffer);
        fileUrl = uploaded.secure_url;
      }

      let tagIds: mongoose.Types.ObjectId[] = [];

      const tagsArray = tags ?? [];

      if (tagsArray && tagsArray.length > 0) {
        for (let tagname of tagsArray) {
          let tag = await TagModel.findOne({ title: tagname });

          if (!tag) {
            tag = await TagModel.create({
              title: tagname,
            });
          }

          tagIds.push(tag._id);
        }
      }

      const content = await ContentModel.create({
        title: title,
        link: link || null,
        type: type,
        notes: notes || null,
        userId: new mongoose.Types.ObjectId(userId),
        tags: tagIds || [],
        tagNames: tagsArray,
        imageUrl: fileUrl || "",
        ...(uploaded ? { imagePublicId: uploaded.public_id, imageResourceType: uploaded.resource_type } : {}),
        sharing: sharing,
        intent, why, triagedAt: intent || why ? new Date() : null,
        ...enrichmentFields(link),
      });
      // Keep optional background scheduling failures outside upload compensation.
      await scheduleEnrichment(content._id.toString());
      // Linked items are embedded once their metadata has arrived.
      if (!link) await scheduleEmbedding(content._id.toString());

      res.status(201).json({ message: "Content added." });
    } catch (e) {
      if (uploaded?.public_id) await deleteAsset(uploaded.public_id, uploaded.resource_type, req.log.bindings().requestId as string);
      next(e);
    }
  },
);

router.post(
  "/star/:contentId",
  AuthMiddleware,
  async (req: CustomRequest, res) => {
    const userId = req.userId;
    const contentId = req.params.contentId as string;

    if (!mongoose.isObjectIdOrHexString(contentId)) {
      return res.status(400).json({ message: "Invalid content ID." });
    }

    const content = await ContentModel.findOne({
      _id: new mongoose.Types.ObjectId(contentId),
      userId: new mongoose.Types.ObjectId(userId),
    }).select("_id");

    if (!content) {
      return res.status(404).json({ message: "Content not found." });
    }

    const removed = await StarModel.findOneAndDelete({
      contentId: new mongoose.Types.ObjectId(contentId),
      userId: new mongoose.Types.ObjectId(userId),
    });

    if (removed) {
      return res.status(200).send({ message: "Removed from starred" });
    } else {
      try {
        await StarModel.create({
          contentId: new mongoose.Types.ObjectId(contentId),
          userId: new mongoose.Types.ObjectId(userId),
        });
      } catch (error) {
        if (!(typeof error === "object" && error !== null && "code" in error && error.code === 11000)) throw error;
        return res.status(200).send({ message: "Already starred." });
      }
      res.status(200).send({ message: "Starred." });
    }
  },
);

router.get("/star", AuthMiddleware, async (req: CustomRequest, res) => {
  const { limit, boundary } = pagination(req.query);
  const type = contentSchema.shape.type.optional().parse(req.query.type);
  const result = await readContentPage({ userId: new mongoose.Types.ObjectId(req.userId), ...boundary, ...(type ? { type } : {}) }, limit, true);
  res.json({ starredPosts: result.contents.map(contentId => ({ contentId })), nextCursor: result.nextCursor });
});

router.get("/user", AuthMiddleware, async (req: CustomRequest, res) => {
  const userId = req.userId;

  const userInfo = await UserModel.findOne({
    _id: new mongoose.Types.ObjectId(userId),
  }).select("_id username sharedQuote aiFeaturesEnabled").lean();

  return res.status(200).json({ user: userInfo && { ...userInfo, aiFeaturesEnabled: aiFeaturesOn(userInfo) } });
});

router.get(
  "/content",
  AuthMiddleware,
  async (req: CustomRequest, res: Response) => {
    const { limit, boundary } = pagination(req.query);
    const type = contentSchema.shape.type.optional().parse(req.query.type);
    const intent = intentSchema.optional().parse(req.query.intent);
    const view = z.enum(["inbox", "recent"]).optional().parse(req.query.view);
    if (view === "recent") return res.json(await readRecentlyOpened(new mongoose.Types.ObjectId(req.userId), limit));
    res.json(await readContentPage({
      userId: new mongoose.Types.ObjectId(req.userId), ...boundary, ...(type ? { type } : {}), ...(intent ? { intent } : {}), ...(view ? inboxFilter() : {}),
    }, limit));
  },
);

router.delete(
  "/content/:contentId",
  AuthMiddleware,
  async (req: CustomRequest, res, next) => {
    try {
      const userId = req.userId;
      const contentId = req.params.contentId as string;

      const deleted = await ContentModel.findOneAndDelete({
        _id: new mongoose.Types.ObjectId(contentId),
        userId: new mongoose.Types.ObjectId(userId),
      });

      if (deleted) {
        await StarModel.deleteMany({ contentId: deleted._id });
        await deleteEmbedding(deleted._id);
        if (deleted.imagePublicId) await deleteAsset(deleted.imagePublicId, deleted.imageResourceType || "image", req.log.bindings().requestId as string);
        res.json({ message: "Content deleted successfully." });
      } else {
        res.status(404).json({ message: "Content not found." });
      }
    } catch (e) {
      next(e);
    }
  },
);

const contentUpdateSchema = contentSchema.partial().extend({
  link: z.preprocess(value => value === "" ? null : value,
    z.url().refine(value => /^https?:\/\//i.test(value) && URL.canParse(value) && !new URL(value).username && !new URL(value).password, "Link must use HTTP or HTTPS without credentials").nullable().optional()),
  notes: z.preprocess(value => value === "" ? null : value, z.string().max(5000).nullable().optional()),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).nullable().optional(),
  sharing: z.enum(["public", "private"]).optional(),
});

router.put(
  "/content/:contentId",
  AuthMiddleware,
  async (req: CustomRequest, res, next) => {
    try {
      const userId = req.userId;
      const contentId = req.params.contentId as string;

      const { title, link, tags, type, notes, sharing, intent, why } = contentUpdateSchema.parse(
        req.body,
      );

      let tagIds: mongoose.Types.ObjectId[] = [];
      if (tags) {
        for (let tagname of tags) {
          let tag = await TagModel.findOne({ title: tagname });

          if (!tag) {
            tag = await TagModel.create({ title: tagname });
          }

          tagIds.push(tag._id);
        }
      }

      const updateData: any = {};
      if (title !== undefined) updateData.title = title;
      if (type !== undefined) updateData.type = type;
      if (link !== undefined) updateData.link = link;
      if (tags !== undefined) Object.assign(updateData, { tags: tagIds, tagNames: tags ?? [] });
      if (notes !== undefined) updateData.notes = notes;
      if (sharing !== undefined) updateData.sharing = sharing;
      if (intent !== undefined) updateData.intent = intent;
      if (why !== undefined) updateData.why = why;
      const previous = link !== undefined ? await ContentModel.findOne({ _id: contentId, userId: new mongoose.Types.ObjectId(userId) }).select("link").lean() : null;
      const linkChanged = !!previous && link !== undefined && link !== previous.link;
      if (linkChanged) Object.assign(updateData, enrichmentFields(link));

      const result = await ContentModel.updateOne(
        {
          _id: new mongoose.Types.ObjectId(contentId),
          userId: new mongoose.Types.ObjectId(userId),
        },
        {
          $set: updateData,
        },
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({ message: "Content not found." });
      }
      if (intent || why) await markTriaged(ownedContent(req));
      if (linkChanged) await scheduleEnrichment(contentId);
      // A new link is embedded after enrichment. Unchanged text is skipped by the job itself.
      if (!(linkChanged && link) && [title, link, tags, notes, intent, why].some(value => value !== undefined)) await scheduleEmbedding(contentId);
      res.json({ message: "Content updated successfully." });
    } catch (e) {
      next(e);
    }
  },
);

const shareSchema = z.boolean();

// router.post("/brain/share", AuthMiddleware, async (req: CustomRequest, res) => {
//   try {
//     const userId = req.userId;
//     const share = shareSchema.parse(req.body.share);

//     if (share) {
//       const isAlreadySharing = await LinkModel.findOne({
//         userId: new mongoose.Types.ObjectId(userId),
//       });

//       if (isAlreadySharing) {
//         res.json({
//           message: "/brain/" + isAlreadySharing.hash,
//         });
//         return;
//       }

//       const hash = generateHash(10);
//       await LinkModel.create({
//         userId: new mongoose.Types.ObjectId(userId),
//         hash: hash,
//       });

//       res.json({
//         message: "/brain/" + hash,
//       });
//     } else {
//       await LinkModel.deleteOne({
//         userId: new mongoose.Types.ObjectId(userId),
//       });

//       res.json({ message: "Link removed." });
//     }
//   } catch (e) {
//     if (e instanceof z.ZodError) {
//       return res.status(400).json({ errors: e.issues });
//     }
//     res.status(500).json({ message: "Server error" });
//   }
// });

// router.post("/brain/share", AuthMiddleware, async (req: CustomRequest, res) => {
//   try {
//     const userId = req.userId;
//     const share = shareSchema.parse(req.body.share);

//     if (share) {
//       const isAlreadySharing = await LinkModel.findOne({
//         userId: new mongoose.Types.ObjectId(userId),
//       });
//       if (isAlreadySharing?.share) {
//         res.json({
//           message: "/brain/" + isAlreadySharing.hash,
//         });
//         return;
//       }

//       const updateLink = await LinkModel.updateOne(
//         {
//           userId: new mongoose.Types.ObjectId(userId),
//         },
//         {
//           $set: {
//             share: true,
//           },
//         },
//       );
//       res.json({ updateLink });
//       // res.json({
//       //   message: "/brain/" + updateLink?.hash,
//       // });
//     } else {
//       const hash = generateHash(10);
//       const newLink = await LinkModel.create({
//         userId: new mongoose.Types.ObjectId(userId),
//         hash: hash,
//         share: true,
//       });

//       res.json({ message: "Link removed." });
//     }
//   } catch (e) {
//     if (e instanceof z.ZodError) {
//       return res.status(400).json({ errors: e.issues });
//     }
//     res.status(500).json({ message: "Server error" });
//   }
// });

router.get("/brain/share", AuthMiddleware, async (req: CustomRequest, res) => {
  const board = await LinkModel.findOne({ userId: new mongoose.Types.ObjectId(req.userId) }).lean();
  res.json({ enabled: board?.share === true, path: board ? "/brain/" + board.hash : null });
});

router.post("/brain/share", AuthMiddleware, async (req: CustomRequest, res) => {
  const share = z.boolean().parse(req.body?.share);
  const userId = new mongoose.Types.ObjectId(req.userId);
  const board = share
    ? await LinkModel.findOneAndUpdate({ userId }, {
        $set: { share: true }, $setOnInsert: { hash: generateBoardSlug(), userId },
      }, { upsert: true, returnDocument: "after" })
    : await LinkModel.findOneAndUpdate({ userId }, { $set: { share: false } }, { returnDocument: "after" });
  if (!board) return res.status(404).json({ error: { code: "not_found", message: "Board not found." }, message: "Board not found." });
  res.json({ enabled: share, path: "/brain/" + board.hash, message: share ? "Sharing enabled." : "Sharing restricted." });
});

router.get("/brain/:shareId", async (req, res) => {
  try {
    const shareId = req.params.shareId;

    const brain = await LinkModel.findOne({ hash: shareId });

    if (!brain || !brain.userId) {
      return res.status(404).json({ message: "Sorry! No such brains." });
    }

    const owner = await UserModel.findById(brain.userId)
      .select("username sharedQuote deletedAt")
      .lean();

    if (!owner || owner.deletedAt) {
      return res.status(404).json({ message: "Sorry! No such brains." });
    }

    if (brain.share === true) {
      const content = await ContentModel.find({
        userId: brain.userId,
        sharing: "public",
      }).sort({ createdAt: -1 }).select(publicContentProjection).populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean();

      const shareQuote = {
        username: owner.username,
        sharedQuote: owner.sharedQuote,
      };

      return res.json({ content: content.map(toPublicContentDTO), shareQuote });
    } else {
      return res.status(403).json({ message: "This brain is not shared." });
    }
  } catch (e) {
    req.log.error({ err: requestError(e) }, "Public board lookup failed");
    return res.status(500).json({ message: "Server error" });
  }
});

router.post(
  "/brain/make-public/",
  AuthMiddleware,
  async (req: CustomRequest, res) => {
    try {
      const userId = req.userId;
      const contentId = req.body.contentId as string;

      const findContent = await ContentModel.findOne({
        userId: new mongoose.Types.ObjectId(userId),
        _id: new mongoose.Types.ObjectId(contentId),
      });

      if (!findContent) {
        return res.status(404).json({ message: "Content not found." });
      }

      const sharing = findContent.sharing;
      const setSharing = sharing === "public" ? "private" : "public";

      await ContentModel.updateOne(
        {
          userId: new mongoose.Types.ObjectId(userId),
          _id: new mongoose.Types.ObjectId(contentId),
        },
        {
          $set: {
            sharing: setSharing,
          },
        },
      );

      res.json({
        message: setSharing === "public" ? "public" : "private",
      });
    } catch (e) {
      res.status(500).json({ message: "Server error" });
    }
  },
);

//search route
router.get(
  ["/content/search", "/content/search/:querySearch"],
  AuthMiddleware,
  searchLimiter,
  async (req: CustomRequest, res, next) => {
    try {
      const userId = req.userId;
      const querySearch = z.string().trim().min(1).max(100).parse(req.params.querySearch ?? req.query.q);
      const { limit } = pagination(req.query);
      const type = contentSchema.shape.type.optional().parse(req.query.type);
      const intent = intentSchema.optional().parse(req.query.intent);
      const starred = z.enum(["true", "false"]).default("false").parse(req.query.starred) === "true";
      // Results are one ranked page, so there is nothing after it. Cursors only come from older clients.
      if (req.query.cursor) return res.json({ searchResults: [], nextCursor: null, starredIds: [], mode: "lexical" });
      const { results, starredIds, mode } = await searchContent(new mongoose.Types.ObjectId(req.userId), querySearch, { type, intent, starred }, limit);
      res.json({ searchResults: results, nextCursor: null, starredIds, mode });
    } catch (e) {
      next(e);
    }
  },
);

router.post("/chat-ai", AuthMiddleware, chatLimiter, async (req: CustomRequest, res, next) => {
  const userId = req.userId;
  try {
    const { question } = z.object({ question: z.string().trim().min(1).max(500) }).parse(req.body);
    if (!await aiEnabledFor(new mongoose.Types.ObjectId(userId))) {
      const message = "AI features are turned off for your account. You can turn them on in Settings.";
      return res.status(403).json({ error: { code: "ai_unavailable", message }, message });
    }
    if (!model) {
      const message = "AI features are unavailable.";
      return res.status(503).json({ error: { code: "ai_unavailable", message }, message });
    }

    const userContent = await ContentModel.find({
      userId: new mongoose.Types.ObjectId(userId),
    }).populate("tags", "title");

    const words = question.toLowerCase().split(" ");

    // Filter out common stop words
    const stopWords = new Set([
      "what",
      "is",
      "the",
      "that",
      "i",
      "a",
      "an",
      "and",
      "or",
      "in",
      "on",
      "at",
      "to",
      "for",
      "of",
      "this",
      "you",
      "me",
      "my",
      "they",
    ]);
    const meaningfulWords = words.filter(
      (word: string) => !stopWords.has(word) && word.length > 2,
    );

    const relevantContent = userContent
      .map((item) => {
        const tagTitles = (item.tags as any[])
          .map((tag: any) => tag.title)
          .join(" ");
        const text =
          `${item.title} ${item.notes} ${item.link} ${item.type} ${tagTitles} ${item.meta?.title ?? ""} ${item.meta?.description ?? ""} ${item.meta?.siteName ?? ""}`.toLowerCase();

        // Count how many meaningful words match
        const matchCount = meaningfulWords.filter((word: string) =>
          text.includes(word),
        ).length;

        return { item, matchCount };
      })
      .filter(({ matchCount }) => matchCount > 0) //keep only items with at least 1 match
      .sort((a, b) => b.matchCount - a.matchCount) //rank them, arrange by highest score to lowest score
      .map(({ item }) => item); //and extracct just the items, no matchcount

    const topContent = relevantContent.slice(0, 5);

    if (topContent.length === 0) {
      return res.json({
        answer: "I couldn't find anything relevant in your saved content.",
      });
    }

    const prompt = `
You are a friendly and intelligent assistant chatting with a user about their saved content.

Your tone should be:
- Conversational and natural (like ChatGPT)
- Helpful and slightly engaging
- Not robotic or overly formal

User Question:
${question}

Here is the user's saved content:
${topContent
  .map(
    (c, i) => `
${i + 1}.
Title: ${displayTitle({ title: c.title ?? null, link: c.link ?? null, meta: { title: c.meta?.title ?? null } })}
Notes: ${c.notes}
Link: ${c.link}
Type: ${c.type}
Tags: ${(c.tags as any[]).map((tag: any) => tag.title).join(", ") || "No tags"}
`,
  )
  .join("\n")}

Instructions:
- Answer like you're having a conversation with the user
- Use a friendly tone (e.g., "Looks like you saved...", "You have a few things about...")
- ONLY use the provided content to answer
- If multiple items match, naturally summarize them
- If nothing is clearly relevant, say:
  "Hmm, I couldn't find anything relevant in your saved content."
- Keep the answer concise but human-like
- Answer in a conversational tone
- Use proper markdown formatting (bold, lists, paragraphs)
- Do NOT use quotes inside bold text
- Example: **The pink beach:** instead of **"The pink beach":**
`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const answer = response.text();

    // 7. Send response
    res.json({ answer });
  } catch (error: unknown) {
    if (typeof error === "object" && error !== null && "status" in error && error.status === 503) {
      const message = "AI service is currently busy. Please try again in a moment.";
      return res.status(503).json({ error: { code: "provider_busy", message }, message });
    }
    next(error);
  }
});

const commentSchema = z.object({
  comment: z.string().trim().min(1).max(1000),
});

async function getEnabledBoardByShareId(shareId: string) {
  const board = await LinkModel.findOne({ hash: shareId, share: true });
  if (!board || await UserModel.exists({ _id: board.userId, deletedAt: { $ne: null } })) return null;
  return board;
}

router.post(
  "/comments/:shareId",
  AuthMiddleware,
  async (req: CustomRequest, res: Response) => {
    const userId = req.userId;
    const shareId = req.params.shareId as string;

    if (!userId) {
      return res.status(401).json({ message: "Authentication required." });
    }

    const board = await getEnabledBoardByShareId(shareId);
    if (!board) {
      return res.status(404).json({ message: "Board not found." });
    }

    const parsed = commentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid comment.",
        errors: parsed.error.issues,
      });
    }

    const createComment = await CommentModel.create({
      comment: parsed.data.comment,
      userId,
      shareId,
    });

    res.json({ message: "Commented." });
  },
);

router.get(
  "/comments/:shareId",
  async (req: CustomRequest, res: Response) => {
    const shareId = req.params.shareId as string;

    const board = await getEnabledBoardByShareId(shareId);
    if (!board) {
      return res.status(404).json({ message: "Board not found." });
    }

    const getComments = await CommentModel.find({
      shareId: shareId,
    }).sort({ createdAt: 1 });

    return res.json({ message: "Comments fetched.", comments: getComments });
  },
);
const passUpdateSchema = z.object({
  oldPassword: z.string().min(6, "Password must be at least 6 characters"),
  newPassword: z.string().min(6, "Password must be at least 6 characters"),
});
router.put(
  "/password",
  AuthMiddleware,
  async (req: CustomRequest, res: Response) => {
    const userId = req.userId;
    const { oldPassword, newPassword } = passUpdateSchema.parse(req.body);

    if (!oldPassword || !newPassword) {
      return res.json({ message: "Old or New Password is empty." });
    }

    const findUser = await UserModel.findById(userId).select("+password");
    if (!findUser) {
      return res.json({ message: "No user found to update password for." });
    }

    const comparePass = await bcrypt.compare(oldPassword, findUser.password);

    if (comparePass) {
      const hashPass = await hashPassword(newPassword);
      const updatedUser = await UserModel.findByIdAndUpdate(userId, {
        $set: {
          password: hashPass,
        },
        $inc: { tokenVersion: 1 },
      }, { returnDocument: "after" });

      if (!updatedUser) {
        return res.status(401).json({ message: "User no longer exists." });
      }

      return res.json({
        message: "Password updated.",
        token: signToken(updatedUser._id.toString(), updatedUser.tokenVersion),
      });
    } else {
      return res.status(401).json({ message: "Old password is incorrect." });
    }
  },
);
export { router };
