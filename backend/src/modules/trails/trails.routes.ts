import express, { type Response } from "express";
import mongoose from "mongoose";
import * as z from "zod";
import { AuthMiddleware, type CustomRequest } from "../../middlewares/AuthMiddleware.js";
import { publicTrailLimiter, trailsLimiter } from "../../middlewares/rateLimits.js";
import { TRAIL_DESCRIPTION_MAX, TRAIL_NOTE_MAX, TRAIL_STEPS_MAX, TRAIL_TITLE_MAX, trailVisibilities } from "../../shared/trails.js";
import { createTrail, deleteTrail, listTrails, publishTrail, readPublicTrail, readTrail, unknownItems, unpublishTrail, updateTrail, type StepInput } from "./service.js";

export const trailsRouter = express.Router();
const sendError = (res: Response, status: number, code: string, message: string, fields?: unknown) =>
  res.status(status).json({ error: { code, message, ...(fields === undefined ? {} : { fields }) }, message });
const ownerOf = (req: CustomRequest) => new mongoose.Types.ObjectId(req.userId);
const ownedTrail = (req: CustomRequest) => ({ _id: new mongoose.Types.ObjectId(req.params.trailId as string), userId: ownerOf(req) });
// Someone else's trail looks exactly like one that does not exist.
const trailNotFound = (res: Response) => sendError(res, 404, "not_found", "Trail not found.");

trailsRouter.param("trailId", (_req, _res, next, value: string) => {
  next(mongoose.isObjectIdOrHexString(value) ? undefined : new mongoose.Error.CastError("ObjectId", value, "trailId"));
});

const title = z.string().trim().min(1).max(TRAIL_TITLE_MAX), description = z.string().max(TRAIL_DESCRIPTION_MAX);
const itemId = z.string().refine(mongoose.isObjectIdOrHexString, "Invalid item ID.").transform(value => value.toLowerCase());
const stepsSchema = z.array(z.strictObject({ contentId: itemId, note: z.string().max(TRAIL_NOTE_MAX).default("") })).max(TRAIL_STEPS_MAX)
  .refine(steps => new Set(steps.map(step => step.contentId)).size === steps.length, "An item can be in a trail only once.")
  .transform(steps => steps.map(({ contentId, note }): StepInput => ({ contentId: new mongoose.Types.ObjectId(contentId), note })));
const createSchema = z.strictObject({ title, description: description.default(""), steps: stepsSchema.default([]) });
const updateSchema = z.strictObject({ title: title.optional(), description: description.optional() })
  .refine(fields => fields.title !== undefined || fields.description !== undefined, "Nothing to change.");
const visibilitySchema = z.strictObject({ visibility: z.enum(trailVisibilities), makePublic: z.array(itemId).max(TRAIL_STEPS_MAX).default([]) });
const slugSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

/** Sends an error and returns false unless every step is one of the user's own items. */
async function ownsItems(req: CustomRequest, res: Response, steps: StepInput[]) {
  const unknown = await unknownItems(ownerOf(req), steps.map(step => step.contentId));
  if (unknown.length) sendError(res, 400, "unknown_items", "Some of these items are not in your archive.", unknown);
  return !unknown.length;
}

trailsRouter.get("/trails", AuthMiddleware, trailsLimiter, async (req: CustomRequest, res) => {
  res.json({ trails: await listTrails(ownerOf(req)) });
});
trailsRouter.post("/trails", AuthMiddleware, trailsLimiter, async (req: CustomRequest, res) => {
  const fields = createSchema.parse(req.body);
  if (await ownsItems(req, res, fields.steps)) res.status(201).json({ trail: await createTrail(ownerOf(req), fields) });
});
trailsRouter.get("/trails/:trailId", AuthMiddleware, trailsLimiter, async (req: CustomRequest, res) => {
  const trail = await readTrail(ownedTrail(req));
  return trail ? res.json({ trail }) : trailNotFound(res);
});
trailsRouter.patch("/trails/:trailId", AuthMiddleware, trailsLimiter, async (req: CustomRequest, res) => {
  const { title, description } = updateSchema.parse(req.body);
  const trail = await updateTrail(ownedTrail(req), { ...(title === undefined ? {} : { title }), ...(description === undefined ? {} : { description }) });
  return trail ? res.json({ trail }) : trailNotFound(res);
});
trailsRouter.delete("/trails/:trailId", AuthMiddleware, trailsLimiter, async (req: CustomRequest, res) => {
  return await deleteTrail(ownedTrail(req)) ? res.json({ message: "Trail deleted." }) : trailNotFound(res);
});
trailsRouter.put("/trails/:trailId/steps", AuthMiddleware, trailsLimiter, async (req: CustomRequest, res) => {
  const { steps } = z.strictObject({ steps: stepsSchema }).parse(req.body), owned = ownedTrail(req);
  if (!await readTrail(owned)) { trailNotFound(res); return; }
  if (!await ownsItems(req, res, steps)) return;
  const trail = await updateTrail(owned, { steps });
  if (trail) res.json({ trail }); else trailNotFound(res);
});
trailsRouter.put("/trails/:trailId/visibility", AuthMiddleware, trailsLimiter, async (req: CustomRequest, res) => {
  const { visibility, makePublic } = visibilitySchema.parse(req.body), owned = ownedTrail(req);
  if (visibility === "private") {
    const trail = await unpublishTrail(owned);
    return trail ? res.json({ trail }) : trailNotFound(res);
  }
  const result = await publishTrail(owned, makePublic);
  if (!result) return trailNotFound(res);
  if ("trail" in result) return res.json(result);
  const { privateItems } = result, count = privateItems.length;
  return sendError(res, 409, "private_items",
    `${count === 1 ? "1 item is" : `${count} items are`} private: ${privateItems.map(item => item.displayTitle).join(", ")}. A trail can be published only when all its items are public.`, privateItems);
});

trailsRouter.get("/public/trails/:slug", publicTrailLimiter, async (req, res) => {
  const slug = slugSchema.safeParse(req.params.slug);
  const trail = slug.success ? await readPublicTrail(slug.data) : null;
  if (!trail) return trailNotFound(res);
  if (trail === "private") return sendError(res, 403, "trail_private", "This trail is private.");
  return res.json({ trail });
});
