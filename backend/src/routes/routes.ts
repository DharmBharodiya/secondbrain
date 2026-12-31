import express from "express";
import type { Response } from "express";
import bcrypt from "bcrypt";
import {
  ContentModel,
  LinkModel,
  UserModel,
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
import { deleteAsset } from "../utils/assets.js";
import { useTags } from "../utils/tags.js";
import { signToken } from "../utils/tokens.js";
import { hashPassword } from "../utils/passwords.js";
import { env } from "../config/env.js";
import { enrichmentFields, scheduleEnrichment } from "../enrichment/handler.js";
import { noPalette } from "../modules/colors/job.js";
import { checkImageLink, imageFile, readDataImage, type ImageCheck } from "../modules/images/link.js";
import { imageProblems, isDataImage, unwrapImageUrl } from "../shared/imageLinks.js";
import { canonicalizeUrl } from "../shared/urls.js";
import { colorSchema, readColorPage } from "../modules/colors/query.js";
import { deleteEmbedding, scheduleEmbedding, setAiFeatures } from "../modules/search/embeddings.js";
import { aiFeaturesOn } from "../modules/search/aiSetting.js";
import { DELETE_CONFIRMATION, requestAccountDeletion } from "../modules/account/deletion.js";
import { searchContent } from "../modules/search/service.js";
import { exportConversations } from "../modules/ask/conversations.js";
import { deleteDismissalsOf, dismissEcho, exportDismissals } from "../modules/echoes/dismissals.js";
import { readEchoes } from "../modules/echoes/service.js";
import { restoreContent } from "../modules/revisit/actions.js";
import { forgetInRevisit } from "../modules/revisit/service.js";
import { revisitSettings, revisitSettingsProjection } from "../modules/revisit/settings.js";
import { exportTokens, revokeAllTokens } from "../modules/tokens/service.js";
import { exportTrails, forgetInTrails, listPublicTrails } from "../modules/trails/service.js";
import { accountDeletionLimiter, aiSettingLimiter, echoesLimiter, enrichmentLimiter, imageCheckLimiter, lookupLimiter, openedLimiter, passwordChangeLimiter, searchLimiter } from "../middlewares/rateLimits.js";
import { contentProjection, publicContentProjection, toContentDTO, toPublicContentDTO, type PopulatedTag } from "../utils/contentDTO.js";
import { setContentVisibility } from "../utils/visibility.js";
import { inboxFilter, markTriaged, recordOpen } from "../utils/inbox.js";
import { captureSchema, contentSchema, describeCapture, findSaved, intentSchema, lookupSchema, saveCapture } from "../utils/saveContent.js";
import { signinLimiter, signupLimiter, contentLimiter, exportLimiter } from "../middlewares/rateLimits.js";


const router = express.Router();

router.get("/export", AuthMiddleware, exportLimiter, async (req: CustomRequest, res) => {
  const userId = new mongoose.Types.ObjectId(req.userId);
  const profile = await UserModel.findById(userId).select("username sharedQuote aiFeaturesEnabled -_id " + revisitSettingsProjection).lean();
  if (!profile) return res.status(401).json({ message: "User no longer exists." });
  const rows = await ContentModel.find({ userId }).sort({ createdAt: -1, _id: -1 })
    .select(contentProjection + " revisitDoneAt revisitSnoozeCount nextRevisitAt lastRevisitShownAt colorBuckets paletteStatus paletteSource").populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean();
  const contents = rows.map(row => ({
    ...toContentDTO(row), triagedAt: row.triagedAt?.toISOString() ?? null,
    revisitDoneAt: row.revisitDoneAt?.toISOString() ?? null, revisitSnoozeCount: row.revisitSnoozeCount ?? null,
    nextRevisitAt: row.nextRevisitAt?.toISOString() ?? null, lastRevisitShownAt: row.lastRevisitShownAt?.toISOString() ?? null,
    palette: (row.palette ?? []).map(({ hex, lab, weight }) => ({ hex, lab, weight })), colorBuckets: row.colorBuckets ?? [],
    paletteStatus: row.paletteStatus ?? "none", paletteSource: row.paletteSource ?? null,
  }));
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
    profile: { username: profile.username, sharedQuote: profile.sharedQuote ?? "", aiFeaturesEnabled: aiFeaturesOn(profile), ...revisitSettings(profile) },
    contents, starredItemIds,
    board: { enabled: board?.share === true, path: board ? "/brain/" + board.hash : null },
    conversations: await exportConversations(userId),
    echoDismissals: await exportDismissals(userId),
    trails: await exportTrails(userId),
    connectedApps: await exportTokens(userId),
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

router.get("/content/lookup", AuthMiddleware, lookupLimiter, async (req: CustomRequest, res) => {
  const hash = z.string().regex(/^[a-f\d]{64}$/).optional().parse(req.query.hash);
  // The browser sends the hash of image data that was pasted, which has no address to look up.
  const url = hash ? undefined : lookupSchema.parse(req.query.url);
  res.json({ matches: await findSaved(new mongoose.Types.ObjectId(req.userId), { url, hash }) });
});

// Tells the capture form how a link would be saved. Saving checks it again, so nothing here is trusted later.
router.post("/content/check-image", AuthMiddleware, imageCheckLimiter, async (req: CustomRequest, res) => {
  const { link, type } = z.object({ link: lookupSchema, type: z.literal("image").optional() }).parse(req.body);
  const { image, problem } = await checkImageLink({ link, type });
  res.json({
    isImage: !!image, url: image ? unwrapImageUrl(link) : null, reason: problem && imageProblems[problem],
    matches: image ? await findSaved(new mongoose.Types.ObjectId(req.userId), { url: link, hash: image.hash }) : [],
  });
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
router.post("/content/:contentId/restore", AuthMiddleware, async (req: CustomRequest, res) => {
  if (!await restoreContent(ownedContent(req))) return res.status(404).json({ message: "Content not found." });
  return res.json({ message: "Back in your Library." });
});
const visibilitySchema = z.strictObject({ sharing: z.enum(["public", "private"]) });
router.put("/content/:contentId/visibility", AuthMiddleware, async (req: CustomRequest, res) => {
  const { sharing } = visibilitySchema.parse(req.body), owned = ownedContent(req);
  if (!await setContentVisibility(owned, sharing)) return res.status(404).json({ message: "Content not found." });
  return res.json({ sharing });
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

// Not a 401: the session is still valid, and clients sign out on that status.
function sendWrongPassword(res: Response) {
  const message = "Password is incorrect.";
  return res.status(403).json({ error: { code: "wrong_password", message }, message });
}
const accountDeletionSchema = z.object({ password: z.string().min(1), confirmation: z.string() });
router.delete("/user", AuthMiddleware, accountDeletionLimiter, async (req: CustomRequest, res) => {
  const { password, confirmation } = accountDeletionSchema.parse(req.body);
  if (confirmation !== DELETE_CONFIRMATION) {
    const message = `Type "${DELETE_CONFIRMATION}" to confirm.`;
    return res.status(400).json({ error: { code: "confirmation_mismatch", message }, message });
  }
  const user = await UserModel.findById(req.userId).select("+password").lean();
  if (!user || !await bcrypt.compare(password, user.password)) return sendWrongPassword(res);
  await requestAccountDeletion(user._id);
  return res.status(202).json({ message: "Your account is closed. Its data is being deleted." });
});

router.put("/user/ai-features", AuthMiddleware, aiSettingLimiter, async (req: CustomRequest, res) => {
  const { aiFeaturesEnabled } = z.object({ aiFeaturesEnabled: z.boolean() }).parse(req.body);
  await setAiFeatures(new mongoose.Types.ObjectId(req.userId), aiFeaturesEnabled);
  res.json({ aiFeaturesEnabled, message: aiFeaturesEnabled ? "AI features are on. Search by meaning will cover your saves shortly." : "AI features are off." });
});

// Image data can be pasted in place of a link or a note. It is taken out, so that it is never stored as either.
async function readCapture(body: Record<string, unknown>, hasFile: boolean) {
  const field = (["link", "text"] as const).find(name => typeof body[name] === "string" && isDataImage(body[name]));
  const pasted = field && !hasFile ? await readDataImage(body[field]) : null;
  if (!pasted?.image) {
    // Text stays a note, as before. A link has to be an address, so say what is wrong with this one.
    if (pasted?.problem && field === "link") throw new z.ZodError([{ code: "custom", path: ["link"], message: `This image can't be saved: ${imageProblems[pasted.problem]}.` }]);
    return { capture: captureSchema.parse(body), pasted: null };
  }
  const { [field!]: _data, ...rest } = body;
  return { capture: captureSchema.parse(rest), pasted };
}

router.post(
  "/content",
  AuthMiddleware,
  contentLimiter,
  upload.single("file"),
  async (req: CustomRequest, res: Response, next) => {
    try {
      const file = req.file; // the req.file here is populated my multer
      const { capture, pasted } = await readCapture(req.body ?? {}, !!file);
      let found: ImageCheck;
      if (file) {
        const { type } = describeCapture(capture, true);
        const detected = await fileTypeFromBuffer(file.buffer).catch(() => undefined);
        if (type !== "image" || !detected || !imageMimeTypes.has(detected.mime)) {
          throw new multer.MulterError("LIMIT_UNEXPECTED_FILE");
        }
        found = { image: imageFile(file.buffer, { sourceKind: capture.sourceKind ?? null }), problem: null };
      } else {
        // Refuse an empty capture before looking at any address.
        if (!pasted) describeCapture(capture);
        found = pasted ?? await checkImageLink(capture);
      }

      const { contentId, reason } = await saveCapture(new mongoose.Types.ObjectId(req.userId), capture, found, req.log.bindings().requestId as string);

      res.status(201).json({ message: reason ? `Saved as a link, because ${reason}.` : "Content added.", contentId: contentId.toString(), ...(reason ? { reason } : {}) });
    } catch (e) {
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
  const result = await readContentPage({ userId: new mongoose.Types.ObjectId(req.userId), archivedAt: null, ...boundary, ...(type ? { type } : {}) }, limit, true);
  res.json({ starredPosts: result.contents.map(contentId => ({ contentId })), nextCursor: result.nextCursor });
});

router.get("/user", AuthMiddleware, async (req: CustomRequest, res) => {
  const userId = req.userId;

  const userInfo = await UserModel.findOne({
    _id: new mongoose.Types.ObjectId(userId),
  }).select("_id username sharedQuote aiFeaturesEnabled " + revisitSettingsProjection).lean();

  return res.status(200).json({ user: userInfo && { ...userInfo, aiFeaturesEnabled: aiFeaturesOn(userInfo), ...revisitSettings(userInfo) } });
});

router.get(
  "/content",
  AuthMiddleware,
  async (req: CustomRequest, res: Response) => {
    const { limit, boundary, after } = pagination(req.query);
    const color = colorSchema.optional().parse(req.query.color);
    const type = contentSchema.shape.type.optional().parse(req.query.type);
    const intent = intentSchema.optional().parse(req.query.intent);
    const view = z.enum(["inbox", "recent", "archived"]).optional().parse(req.query.view);
    if (view === "recent") return res.json(await readRecentlyOpened(new mongoose.Types.ObjectId(req.userId), limit));
    const filter = {
      userId: new mongoose.Types.ObjectId(req.userId), archivedAt: view === "archived" ? { $ne: null } : null,
      ...(type ? { type } : {}), ...(intent ? { intent } : {}), ...(view === "inbox" ? inboxFilter() : {}),
    };
    if (color) {
      // A cursor from a list without a color has no place in this ranking.
      const cursor = after && { ...after, score: z.number("Invalid cursor").parse(after.score) };
      return res.json(await readColorPage(filter, color, limit, cursor));
    }
    res.json(await readContentPage({ ...filter, ...boundary }, limit));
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
        await deleteDismissalsOf(new mongoose.Types.ObjectId(userId), deleted._id);
        await forgetInRevisit(new mongoose.Types.ObjectId(userId), deleted._id);
        await forgetInTrails(new mongoose.Types.ObjectId(userId), deleted._id);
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

      const updateData: any = {};
      if (title !== undefined) updateData.title = title;
      if (type !== undefined) updateData.type = type;
      if (link !== undefined) updateData.link = link;
      if (tags !== undefined) Object.assign(updateData, { tags: await useTags(tags ?? []), tagNames: tags ?? [] });
      if (notes !== undefined) updateData.notes = notes;
      if (sharing !== undefined) updateData.sharing = sharing;
      if (intent !== undefined) updateData.intent = intent;
      if (why !== undefined) updateData.why = why;
      const previous = link !== undefined ? await ContentModel.findOne({ _id: contentId, userId: new mongoose.Types.ObjectId(userId) }).select("link imageUrl sourceUrl").lean() : null;
      const linkChanged = !!previous && link !== undefined && link !== previous.link;
      // The old thumbnail goes with the old link, and its colors with it. An uploaded image stays.
      if (linkChanged) Object.assign(updateData, enrichmentFields(link), previous.imageUrl ? {} : noPalette);
      // Without a link of its own, a copied image is recognized by its source again.
      if (linkChanged && !link && previous.sourceUrl) updateData.canonicalUrl = canonicalizeUrl(previous.sourceUrl);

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

      return res.json({ content: content.map(toPublicContentDTO), shareQuote, trails: await listPublicTrails(brain.userId) });
    } else {
      return res.status(403).json({ message: "This brain is not shared." });
    }
  } catch (e) {
    req.log.error({ err: requestError(e) }, "Public board lookup failed");
    return res.status(500).json({ message: "Server error" });
  }
});

// Kept for older clients. The app uses PUT /content/:contentId/visibility, which cannot do the opposite of what was meant.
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
      const color = colorSchema.optional().parse(req.query.color);
      const starred = z.enum(["true", "false"]).default("false").parse(req.query.starred) === "true";
      // Results are one ranked page, so there is nothing after it. Cursors only come from older clients.
      if (req.query.cursor) return res.json({ searchResults: [], nextCursor: null, starredIds: [], mode: "lexical" });
      const { results, starredIds, mode } = await searchContent(new mongoose.Types.ObjectId(req.userId), querySearch, { type, intent, starred, color }, limit);
      res.json({ searchResults: results, nextCursor: null, starredIds, mode });
    } catch (e) {
      next(e);
    }
  },
);

// After the other GET /content/... routes, whose last part would otherwise be read as an ID.
router.get("/content/:contentId", AuthMiddleware, async (req: CustomRequest, res) => {
  const { contents: [content] } = await readContentPage(ownedContent(req), 1);
  if (!content) return res.status(404).json({ message: "Content not found." });
  return res.json({ content });
});

router.get("/content/:contentId/echoes", AuthMiddleware, echoesLimiter, async (req: CustomRequest, res) => {
  const { _id, userId } = ownedContent(req);
  const result = await readEchoes(userId, _id);
  if (!result) return res.status(404).json({ message: "Content not found." });
  return res.json(result);
});
router.post("/content/:contentId/echoes/:otherId/dismiss", AuthMiddleware, echoesLimiter, async (req: CustomRequest, res) => {
  const other = req.params.otherId as string;
  if (!mongoose.isObjectIdOrHexString(other)) throw new mongoose.Error.CastError("ObjectId", other, "otherId");
  const { _id, userId } = ownedContent(req), otherId = new mongoose.Types.ObjectId(other);
  if (_id.equals(otherId)) return res.status(400).json({ message: "An item cannot be dismissed from itself." });
  if (!await dismissEcho(userId, _id, otherId)) return res.status(404).json({ message: "Content not found." });
  return res.json({ message: "Marked as not related." });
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
  passwordChangeLimiter,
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
        appsDisconnected: await revokeAllTokens(updatedUser._id),
        token: signToken(updatedUser._id.toString(), updatedUser.tokenVersion),
      });
    } else {
      return sendWrongPassword(res);
    }
  },
);
export { router };
