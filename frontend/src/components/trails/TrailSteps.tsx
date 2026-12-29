import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type UniqueIdentifier } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, X } from "lucide-react";
import { TRAIL_NOTE_MAX, TRAIL_STEPS_MAX, type TrailStep } from "../../../../backend/src/shared/trails";
import Thumbnail from "../ui/Thumbnail";
import { field } from "./styles";
import VisibilityBadge from "./VisibilityBadge";

const iconButton = "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-gray-500 hover:border-orange-700 aria-disabled:cursor-not-allowed aria-disabled:opacity-60";
interface StepProps { step: TrailStep; index: number; count: number; onMove: (direction: "up" | "down") => void; onNote: (note: string) => void; onRemove: () => void }

function Step({ step: { contentId, item, note, sharing }, index, count, onMove, onNote, onRemove }: StepProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: contentId });
  const id = useId();
  const title = item.displayTitle;
  return <li ref={setNodeRef} data-step={contentId} style={{ transform: CSS.Translate.toString(transform), transition }}
    className={`relative min-w-0 rounded-2xl bg-white p-4 text-black ${isDragging ? "z-10 shadow-2xl" : ""}`}>
    <div className="flex min-w-0 items-center gap-3">
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Drag to reorder: ${title}`} className={`${iconButton} touch-none cursor-grab`}><GripVertical size={18} aria-hidden="true" /></button>
      <Thumbnail key={item.thumbnail} src={item.thumbnail} className="size-12" />
      <div className="min-w-0 flex-1">
        <h4 className="line-clamp-2 font-semibold wrap-anywhere"><span className="sr-only">Step </span>{index + 1}. {title}</h4>
        <VisibilityBadge value={sharing} />
      </div>
    </div>
    <div className="mt-3 flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1 basis-60">
        <label htmlFor={id} className="mb-1 block text-sm">Note <span className="sr-only">for {title}</span> (Markdown)</label>
        <textarea id={id} rows={2} maxLength={TRAIL_NOTE_MAX} value={note} onChange={event => onNote(event.target.value)} className={`${field} block w-full`} />
      </div>
      <div className="flex gap-2">
        {/* Not "disabled" at the ends, which would take the focus away after the last move. */}
        <button type="button" data-move="up" aria-label={`Move up: ${title}`} aria-disabled={index === 0} className={iconButton} onClick={() => onMove("up")}><ArrowUp size={18} aria-hidden="true" /></button>
        <button type="button" data-move="down" aria-label={`Move down: ${title}`} aria-disabled={index === count - 1} className={iconButton} onClick={() => onMove("down")}><ArrowDown size={18} aria-hidden="true" /></button>
        <button type="button" data-remove aria-label={`Remove from trail: ${title}`} className={iconButton} onClick={onRemove}><X size={18} aria-hidden="true" /></button>
      </div>
    </div>
  </li>;
}

export default function TrailSteps({ steps, onChange }: { steps: TrailStep[]; onChange: (update: (steps: TrailStep[]) => TrailStep[]) => void }) {
  const list = useRef<HTMLOListElement>(null);
  const [message, setMessage] = useState("");
  const [removed, setRemoved] = useState<{ step: TrailStep; index: number }>();
  const sensors = useSensors(
    // A small distance first, so that a click is not a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const place = (id: UniqueIdentifier) => steps.findIndex(step => step.contentId === id);
  const titleOf = (id: UniqueIdentifier) => steps[place(id)]?.item.displayTitle ?? "Item";
  const at = (id: UniqueIdentifier) => `position ${place(id) + 1} of ${steps.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}, at ${at(active.id)}.`,
    onDragOver: ({ active, over }) => over ? `${titleOf(active.id)} is over ${at(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) => over ? `${titleOf(active.id)} dropped at ${at(over.id)}.` : `${titleOf(active.id)} stays at ${at(active.id)}.`,
    onDragCancel: ({ active }) => `Cancelled. ${titleOf(active.id)} is back at ${at(active.id)}.`,
  };
  const reorder = (id: UniqueIdentifier, to: number) => onChange(current => {
    const from = current.findIndex(step => step.contentId === id);
    return from < 0 ? current : arrayMove(current, from, to);
  });
  const move = (index: number, direction: "up" | "down") => {
    const to = index + (direction === "up" ? -1 : 1), { contentId, item } = steps[index];
    if (to < 0 || to >= steps.length) return;
    // Moving an element in the page can take the focus from the button in it.
    flushSync(() => { setRemoved(undefined); reorder(contentId, to); setMessage(`${item.displayTitle} moved to position ${to + 1} of ${steps.length}.`); });
    list.current?.querySelector<HTMLElement>(`[data-step="${contentId}"] [data-move="${direction}"]`)?.focus();
  };
  const remove = (index: number) => {
    const step = steps[index];
    flushSync(() => { onChange(current => current.filter(({ contentId }) => contentId !== step.contentId)); setRemoved({ step, index }); setMessage(`${step.item.displayTitle} removed.`); });
    document.querySelector<HTMLElement>("[data-undo-remove]")?.focus();
  };
  const undo = () => {
    if (!removed) return;
    const { step, index } = removed;
    flushSync(() => {
      onChange(current => current.some(({ contentId }) => contentId === step.contentId) || current.length >= TRAIL_STEPS_MAX ? current : current.toSpliced(index, 0, step));
      setRemoved(undefined); setMessage(`${step.item.displayTitle} is back.`);
    });
    (list.current?.querySelector<HTMLElement>(`[data-step="${step.contentId}"] [data-remove]`) ?? document.querySelector<HTMLElement>("[data-focus-fallback]"))?.focus();
  };

  return <>
    <p role="status" data-testid="step-message" className="sr-only">{message}</p>
    {removed && <p className="mb-3 text-sm wrap-anywhere">{removed.step.item.displayTitle} was removed. <button type="button" data-undo-remove className="min-h-11 cursor-pointer px-1 font-semibold underline" onClick={undo}>Undo</button></p>}
    <DndContext sensors={sensors} collisionDetection={closestCenter}
      accessibility={{ announcements, screenReaderInstructions: { draggable: "Press space or enter to pick up, the arrow keys to move, space or enter again to drop, and escape to cancel. You can also use the move up and move down buttons." } }}
      onDragEnd={({ active, over }) => { if (over && active.id !== over.id) { setRemoved(undefined); reorder(active.id, place(over.id)); } }}>
      <SortableContext items={steps.map(step => step.contentId)} strategy={verticalListSortingStrategy}>
        <ol ref={list} aria-label="Steps in order" className="flex flex-col gap-3">
          {steps.map((step, index) => <Step key={step.contentId} step={step} index={index} count={steps.length} onMove={direction => move(index, direction)} onRemove={() => remove(index)}
            onNote={note => onChange(current => current.map(other => other.contentId === step.contentId ? { ...other, note } : other))} />)}
        </ol>
      </SortableContext>
    </DndContext>
  </>;
}
