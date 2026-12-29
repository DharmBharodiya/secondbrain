import type { Trail, TrailStep, TrailStepInput } from "../../../backend/src/shared/trails";
import { ApiError } from "./client";

export interface TrailDraft { title: string; description: string; steps: TrailStep[] }
/** `notice` says what was changed on the user's behalf. */
export interface DraftState { draft: TrailDraft; status: "saved" | "waiting" | "saving" | "failed"; error: string; notice: string }
interface Actions {
  saveDetails: (fields: { title: string; description: string }) => Promise<Trail>;
  saveSteps: (steps: TrailStepInput[]) => Promise<Trail>;
  onSaved: (trail: Trail) => Promise<void> | void;
}
const inputs = (steps: TrailStep[]): TrailStepInput[] => steps.map(({ contentId, note }) => ({ contentId, note }));
const sameSteps = (a: TrailStep[], b: TrailStep[]) => JSON.stringify(inputs(a)) === JSON.stringify(inputs(b));
const draftOf = ({ title, description, steps }: Trail): TrailDraft => ({ title, description, steps });

/** Holds what is on screen in the editor and saves it shortly after each change, one request at a time. */
export class TrailDraftStore {
  #state: DraftState;
  #saved: TrailDraft;
  readonly #actions: Actions;
  readonly #delay: number;
  readonly #listeners = new Set<() => void>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<boolean> | undefined;

  constructor(trail: Trail, actions: Actions, delay = 800) {
    this.#saved = draftOf(trail);
    this.#state = { draft: this.#saved, status: "saved", error: "", notice: "" };
    this.#actions = actions; this.#delay = delay;
  }
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  getState = () => this.#state;
  #set(patch: Partial<DraftState>) { this.#state = { ...this.#state, ...patch }; for (const listener of this.#listeners) listener(); }

  // A trail needs a title, so while the field is empty the last one is kept.
  get #title() { return this.#state.draft.title.trim() || this.#saved.title; }
  get #detailsChanged() { return this.#title !== this.#saved.title || this.#state.draft.description !== this.#saved.description; }
  get #stepsChanged() { return !sameSteps(this.#state.draft.steps, this.#saved.steps); }
  get unsaved() { return this.#detailsChanged || this.#stepsChanged; }

  change(update: (draft: TrailDraft) => TrailDraft) {
    this.#set({ draft: update(this.#state.draft), notice: "", ...(this.#running ? {} : { status: "waiting" }) });
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => { void this.flush(); }, this.#delay);
  }
  /** Takes in what the server has, without touching anything the user changed and that is not saved yet. */
  adopt(trail: Trail) {
    const { draft } = this.#state, detailsChanged = this.#detailsChanged, stepsChanged = this.#stepsChanged;
    const next = { ...draft };
    if (!detailsChanged && (trail.title !== this.#saved.title || trail.description !== this.#saved.description)) {
      next.title = trail.title; next.description = trail.description;
      this.#saved = { ...this.#saved, title: trail.title, description: trail.description };
    }
    if (!stepsChanged) { next.steps = trail.steps; this.#saved = { ...this.#saved, steps: trail.steps }; }
    else {
      // The items themselves can have changed, for example from private to public.
      const current = new Map(trail.steps.map(step => [step.contentId, step]));
      next.steps = draft.steps.map(step => ({ ...current.get(step.contentId) ?? step, note: step.note }));
    }
    this.#set({ draft: next });
  }
  /** Saves now. False if something could not be saved. */
  flush(): Promise<boolean> {
    clearTimeout(this.#timer);
    this.#running ??= this.#save().finally(() => { this.#running = undefined; });
    return this.#running;
  }
  // Repeats until nothing is left, because the user can go on editing during a request.
  async #save(): Promise<boolean> {
    while (this.unsaved) {
      this.#set({ status: "saving", error: "" });
      const { draft: { description, steps } } = this.#state, title = this.#title;
      try {
        if (this.#detailsChanged) {
          const trail = await this.#actions.saveDetails({ title, description });
          this.#saved = { ...this.#saved, title, description };
          await this.#actions.onSaved(trail);
        } else {
          const trail = await this.#actions.saveSteps(inputs(steps));
          this.#saved = { ...this.#saved, steps };
          await this.#actions.onSaved(trail);
        }
      } catch (error) {
        const unknown = error instanceof ApiError && error.code === "unknown_items" && Array.isArray(error.fields) ? error.fields as string[] : [];
        const { draft } = this.#state, known = draft.steps.filter(step => !unknown.includes(step.contentId));
        if (known.length === draft.steps.length) {
          this.#set({ status: "failed", error: error instanceof Error ? error.message : "Try again." });
          return false;
        }
        // Deleted elsewhere since the editor was opened.
        this.#set({ draft: { ...draft, steps: known }, notice: "Items that are no longer in your archive were removed from this trail." });
      }
    }
    this.#set({ status: "saved", error: "" });
    return true;
  }
}
