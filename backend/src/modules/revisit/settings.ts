import * as z from "zod";
import { DEFAULT_REVISIT_SIZE, revisitSizes, type RevisitSettings, type RevisitSize } from "../../shared/revisit.js";
import { isTimeZone } from "./calendar.js";

export const revisitSettingsProjection = "revisitEnabled revisitPerDay timeZone";
interface StoredSettings { revisitEnabled?: boolean | null; revisitPerDay?: number | null; timeZone?: string | null }
/** Accounts from before these settings have no values, which means the defaults. */
export function revisitSettings(user: StoredSettings): RevisitSettings {
  return {
    revisitEnabled: user.revisitEnabled !== false,
    revisitPerDay: revisitSizes.includes(user.revisitPerDay as RevisitSize) ? user.revisitPerDay as RevisitSize : DEFAULT_REVISIT_SIZE,
    timeZone: user.timeZone ?? null,
  };
}
export const revisitSettingsSchema = z.object({
  revisitEnabled: z.boolean(), revisitPerDay: z.literal([...revisitSizes]),
  timeZone: z.string().max(64).refine(isTimeZone, "Unknown time zone."),
}).partial().refine(settings => Object.keys(settings).length > 0, "Nothing to change.");
