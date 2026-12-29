import { request } from "../api/client";
import type { MessageResult, PublicTrail } from "../api/types";
import type { Trail, TrailStepInput, TrailSummary, TrailVisibility } from "../../../backend/src/shared/trails";

type TrailResult = { trail: Trail };
export async function GetTrails(token: string, signal?: AbortSignal) {
  return (await request<{ trails: TrailSummary[] }>("/trails", { token, signal })).trails;
}
export async function GetTrail(token: string, id: string, signal?: AbortSignal) {
  return (await request<TrailResult>(`/trails/${id}`, { token, signal })).trail;
}
export async function CreateTrail(token: string, fields: { title: string; steps?: TrailStepInput[] }) {
  return (await request<TrailResult>("/trails", { token, method: "POST", body: JSON.stringify(fields) })).trail;
}
export async function UpdateTrail(token: string, id: string, fields: { title: string; description: string }) {
  return (await request<TrailResult>(`/trails/${id}`, { token, method: "PATCH", body: JSON.stringify(fields) })).trail;
}
export async function SaveTrailSteps(token: string, id: string, steps: TrailStepInput[]) {
  return (await request<TrailResult>(`/trails/${id}/steps`, { token, method: "PUT", body: JSON.stringify({ steps }) })).trail;
}
/** `makePublic` names the private items the user agreed to make public. */
export async function SetTrailVisibility(token: string, id: string, visibility: TrailVisibility, makePublic: string[] = []) {
  return (await request<TrailResult>(`/trails/${id}/visibility`, { token, method: "PUT", body: JSON.stringify({ visibility, makePublic }) })).trail;
}
export function DeleteTrail(token: string, id: string) {
  return request<MessageResult>(`/trails/${id}`, { token, method: "DELETE" });
}
export async function GetPublicTrail(slug: string, signal?: AbortSignal) {
  return (await request<{ trail: PublicTrail }>(`/public/trails/${encodeURIComponent(slug)}`, { token: null, signal })).trail;
}
