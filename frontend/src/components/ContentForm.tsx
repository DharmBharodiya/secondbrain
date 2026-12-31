import ResponsiveImage from "./ResponsiveImage";
import { Input, Select, Textarea } from "./ui/Fields";
import IntentFields from "./ui/IntentFields";
import type { IntentValue } from "../lib/intents";
import { useContext, useEffect, useId, useRef, useState, type ClipboardEvent } from "react";
import { X } from "lucide-react";
import { AuthContext } from "../Context/AuthContext";
import { useContentLookup, useImageCheck, usePastedImageLookup, useUploadNewContent } from "../hooks/useContentQueries";
import { captureUrl, detectType, readPastedImage, typeLabels } from "../lib/content";
import type { ContentItem, ContentType } from "../api/types";

interface ContentFormProps {
  showClose?: boolean; initialValue?: string;
  handleClick: () => void; onContentAdded?: (contentId?: string) => void;
  contentFormOpenFunction: (value: boolean) => void;
  onOpenExisting?: (item: ContentItem) => void;
}
const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];
function imageError(file: File) {
  if (!imageTypes.includes(file.type)) return "Choose a JPEG, PNG, WebP, GIF or AVIF image.";
  if (file.size > 10 * 1024 * 1024) return "Choose an image no larger than 10 MB.";
  return "";
}
function UploadPreview({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => { const url = URL.createObjectURL(file); if (image.current) image.current.src = url; return () => URL.revokeObjectURL(url); }, [file]);
  return <img ref={image} alt={`Preview of ${file.name}`} className="mt-2 h-16 w-16 rounded-md object-cover" />;
}
/** Loaded from the image's own site, which can refuse to show it here. Saving still works then. */
function LinkedImagePreview({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <p className="text-sm">No preview, but this image can be saved.</p>
    : <img src={url} alt="Preview of the linked image" referrerPolicy="no-referrer" className="max-h-48 w-fit max-w-full rounded-md object-contain" onError={() => setFailed(true)} />;
}
export default function ContentForm({ handleClick, showClose = true, initialValue = "", onContentAdded, contentFormOpenFunction, onOpenExisting }: ContentFormProps) {
  const { token } = useContext(AuthContext);
  const [initialImage] = useState(() => readPastedImage(initialValue));
  const [value, setValue] = useState(initialImage ? "" : initialValue), [title, setTitle] = useState("");
  const [override, setOverride] = useState<ContentType | "">(initialImage && "file" in initialImage ? "image" : "");
  const [tags, setTags] = useState(""), [notes, setNotes] = useState("");
  const [message, setMessage] = useState(initialImage && "error" in initialImage ? initialImage.error : ""), [succeeded, setSucceeded] = useState(false);
  const [file, setFile] = useState<File | null>(initialImage && "file" in initialImage ? initialImage.file : null), [fileError, setFileError] = useState("");
  const [pasted, setPasted] = useState(!!file);
  const [sharing, setSharing] = useState("private");
  const [purpose, setPurpose] = useState<IntentValue>({ intent: null, why: "" });
  const input = useRef<HTMLInputElement>(null), fileId = useId(), formId = useId();
  const mutation = useUploadNewContent();
  const link = captureUrl(value);
  const { check, checking } = useImageCheck(token, file || (override && override !== "image") ? "" : link, override === "image" ? "image" : undefined);
  const saved = useContentLookup(token, link), savedImage = usePastedImageLookup(token, pasted ? file : null);
  const existing = saved ?? savedImage ?? check?.matches?.[0];
  const savedAt = new Date(existing?.createdAt ?? "");
  const kind: ContentType = override || (file ? "image" : link ? check?.isImage ? "image" : detectType(link) : "note");
  const clearFile = () => { setFile(null); setPasted(false); setFileError(""); setMessage(""); if (input.current) input.current.value = ""; };
  const reset = () => { setValue(""); setTitle(""); setOverride(""); setTags(""); setNotes(""); setSharing("private"); setPurpose({ intent: null, why: "" }); clearFile(); setSucceeded(false); };
  // Image data is far longer than the field allows, so it is taken as a file before it gets there.
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const image = readPastedImage(event.clipboardData.getData("text"));
    if (!image || mutation.isPending || succeeded) return;
    event.preventDefault();
    if ("error" in image) { setMessage(image.error); return; }
    clearFile(); setFile(image.file); setPasted(true); setOverride("image");
  };
  const submit = async () => {
    if (mutation.isPending || succeeded) return;
    const error = fileError || (file ? imageError(file) : "");
    if (error) { setMessage(error); return; }
    if (!value.trim() && !file && !title.trim()) { setMessage("Paste a link, write a note or choose an image."); return; }
    if (kind === "image" && !file && !link) { setMessage("Please select an image to upload."); return; }
    setMessage("");
    const body = new FormData();
    body.append("title", title.trim()); body.append("link", link); body.append("sharing", sharing);
    // The server detects the type of a link itself, since only it can tell whether an address is an image.
    if (override || !link) body.append("type", kind);
    if (!link && value.trim()) body.append("text", value);
    if (link) body.append("notes", notes);
    tags.split(",").map(tag => tag.trim()).filter(Boolean).forEach(tag => body.append("tags", tag));
    if (purpose.intent) body.append("intent", purpose.intent);
    if (purpose.why.trim()) body.append("why", purpose.why.trim());
    if (kind === "image" && file) { body.append("file", file); if (pasted) body.append("sourceKind", "pasted-image"); }
    try {
      if (!token) { setMessage("Sign in to save content."); return; }
      const result = await mutation.mutateAsync({ token, formData: body });
      reset(); setSucceeded(true); setMessage(result.message); onContentAdded?.(result.contentId);
      // Stay open to explain why an image became a link, unless the form already said so.
      if (!result.reason || result.reason === check?.reason) contentFormOpenFunction(false);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Failed to add content"); }
  };
  return <div className="text-black w-full max-w-80 md:w-100 md:max-w-none min-w-0 p-5 rounded-md relative bg-white">
    {showClose && <button type="button" aria-label="Close form" onClick={handleClick} className="absolute -right-4 -top-4 rounded-full bg-orange-600 p-2 text-white"><X /></button>}
    <h1 className="font-advercase text-xl">add something worth keeping</h1>
    <form className="mt-5 flex w-full flex-col gap-3" onSubmit={event => { event.preventDefault(); void submit(); }} onReset={event => { event.preventDefault(); reset(); }}>
      <label htmlFor={`${formId}-capture`} className="font-semibold">Paste a link or write a note</label>
      <textarea id={`${formId}-capture`} name="capture" autoFocus value={value} maxLength={5000} rows={3} className="w-full rounded-md border border-orange-600 p-3 text-lg" placeholder="Paste a link or write a note" onPaste={paste} onChange={event => { setValue(event.target.value); setMessage(""); }} />
      <output className="w-fit rounded-full bg-orange-100 px-3 py-1 text-sm text-orange-800" aria-label="Detected kind">{typeLabels[kind]}</output>
      {checking && <p role="status" className="text-sm motion-safe:animate-pulse">Checking whether this is an image...</p>}
      {check?.isImage && check.url && <LinkedImagePreview key={check.url} url={check.url} />}
      {check?.reason && <p role="status" className="text-sm">This will be saved as a link, because {check.reason}.</p>}
      {existing && <div role="status" aria-label="Already saved" className="rounded-md border border-orange-300 bg-orange-50 p-3 text-sm">
        <p>{Number.isFinite(savedAt.getTime()) ? `You saved this on ${savedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : "You already saved this"}</p>
        <div className="mt-1 flex gap-4">
          {onOpenExisting && <button type="button" className="min-h-11 text-orange-700 underline" onClick={() => { onOpenExisting(existing); contentFormOpenFunction(false); }}>Open it</button>}
          <button type="submit" disabled={mutation.isPending || succeeded} className="min-h-11 text-orange-700 underline">Save anyway</button>
        </div>
      </div>}
      <IntentFields value={purpose} onChange={setPurpose} disabled={mutation.isPending || succeeded} />
      <label htmlFor={`${formId}-title`} className="text-sm">Title (optional - we'll fill it in)</label>
      <input id={`${formId}-title`} type="text" name="title" placeholder="Title (optional - we'll fill it in)" maxLength={200} value={title} onChange={event => setTitle(event.target.value)} className="w-full rounded-md border border-gray-300 p-2" />
      <Input label="tags" name="tags" value={tags} onChange={event => setTags(event.target.value)} placeholder="Tags - work, fun..." className="w-full rounded-md border border-gray-300 p-2" />
      <Select label="Sharing" name="sharing" value={sharing} onChange={event => setSharing(event.target.value)} className="w-full rounded-md border border-orange-600 p-2"><option value="private">private</option><option value="public">public</option></Select>
      <div className="min-w-0"><label htmlFor={fileId} className="block text-sm font-semibold">Upload an image</label>
        <input id={fileId} ref={input} type="file" name="file" accept={imageTypes.join(",")} disabled={mutation.isPending || succeeded} className="block w-full min-w-0 text-sm file:min-h-11 file:rounded-md file:border-0 file:bg-orange-100 file:px-3 file:text-orange-800"
          onChange={event => { const selected = event.target.files?.[0]; if (!selected) return; const error = imageError(selected); setMessage(error); setFileError(error); if (error) { setFile(null); event.target.value = ""; return; } setFile(selected); setPasted(false); setOverride("image"); }} />
        {file && <><div className="flex items-center gap-2"><span className="min-w-0 flex-1 break-all text-sm">{file.name}</span><button type="button" aria-label="Remove selected image" disabled={mutation.isPending} className="min-h-11 min-w-11" onClick={() => { clearFile(); setOverride(""); }}><X size={18} /></button></div><UploadPreview file={file} /></>}
      </div>
      <details><summary className="cursor-pointer text-sm text-orange-700">More options</summary>
        <Select label="Content type" name="type" value={override} disabled={mutation.isPending || succeeded} className="mt-2 w-full rounded-md border p-2" onChange={event => { const type = event.target.value as ContentType | ""; setOverride(type); if (type && type !== "image") clearFile(); }}>
          <option value="">Auto-detect</option>{Object.entries(typeLabels).map(([type, name]) => <option key={type} value={type}>{name}</option>)}
        </Select>
        {link && <Textarea label="Add your thoughts.." placeholder="Add your thoughts.." value={notes} maxLength={5000} onChange={event => setNotes(event.target.value)} className="mt-2 w-full rounded-md border p-2" />}
      </details>
      <button type="submit" disabled={mutation.isPending || succeeded} className="flex w-full justify-center rounded-md bg-accent-fill px-3 py-2 text-on-accent">add to your archive<ResponsiveImage className="ml-2 h-6 w-6" name="white-logo" sizes="32px" alt="logo" /></button>
      {message && <p role={succeeded ? "status" : "alert"} className={`text-center text-sm ${succeeded ? "text-green-700" : "text-red-600"}`}>{message}</p>}
    </form>
  </div>;
}
