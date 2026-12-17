import ResponsiveImage from "./ResponsiveImage";
import { Input, Select } from "./ui/Fields";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { Link, X } from "lucide-react";
import { AuthContext } from "../Context/AuthContext";
import { useUploadNewContent } from "../hooks/useContentQueries";

interface ContentFormProps {
  showClose?: boolean;
  handleClick: () => void;
  onContentAdded?: () => void;
  contentFormOpenFunction: (value: boolean) => void;
}

const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];
const maxImageBytes = 10 * 1024 * 1024;
function imageError(file: File) {
  if (!imageTypes.includes(file.type)) return "Choose a JPEG, PNG, WebP, GIF or AVIF image.";
  if (file.size > maxImageBytes) return "Choose an image no larger than 10 MB.";
  return "";
}

function UploadPreview({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={image} alt={`Preview of ${file.name}`} className="mt-2 h-16 w-16 rounded-md object-cover" />;
}

const ContentForm = ({
  handleClick, showClose = true,
  onContentAdded,
  contentFormOpenFunction,
}: ContentFormProps) => {
  const { token } = useContext(AuthContext);

  const [title, setTitle] = useState("");
  const [type, setType] = useState("");
  const [link, setLink] = useState("");
  const [tags, setTags] = useState("");
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"success" | "error">("error");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const fileInputId = useId();
  const [sharing, setSharing] = useState("private");

  const uploadContentMutation = useUploadNewContent();
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const clearFile = () => {
    setFile(null); setFileError(""); setMessage(""); setStatus("error");
    if (fileInput.current) fileInput.current.value = "";
  };

  const resetForm = () => {
    clearTimeout(closeTimer.current);
    setTitle(""); setType(""); setLink(""); setTags(""); setNotes("");
    clearFile(); setSharing("private");
  };

  const tagsSorted = () => {
    const newTags = tags
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => tag !== "");
    return newTags;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;
    const error = imageError(selectedFile);
    setMessage(error); setFileError(error); setStatus("error");
    if (error) {
      setFile(null); e.target.value = "";
      return;
    }
    setFile(selectedFile); setType("image");
  };

  const handleSubmit = async () => {
    if (uploadContentMutation.isPending || status === "success") return;
    setStatus("error");
    const uploadError = fileError || (file ? imageError(file) : "");
    if (uploadError) { setMessage(uploadError); return; }
    setMessage("");
    // Validate required fields
    if (!title.trim()) {
      setMessage("Please enter a title");
      return;
    }
    if (!type) {
      setMessage("Please select a content type");
      return;
    }

    const separatedTagsArray = tagsSorted();
    console.log("Separated tags:", separatedTagsArray);
    console.log("Original tags:", tags);
    console.log("Type being sent:", type);

    const formData = new FormData();
    formData.append("title", title);
    formData.append("type", type);
    formData.append("link", link);
    formData.append("sharing", sharing);
    separatedTagsArray.forEach((tag) => formData.append("tags", tag));
    formData.append("notes", notes);
    if (type === "image" && file) {
      formData.append("file", file);
    }

    const isImageHere = () => {
      if (type === "image") {
        if (file) {
          return true;
        } else {
          setMessage("Please select an image to upload.");
          return false;
        }
      }
      return true; // For non-image types, proceed with submission
    };

    try {
      if (token && isImageHere()) {
        const result = await uploadContentMutation.mutateAsync({
          token,
          formData,
        });

        resetForm();
        setStatus("success");
        setMessage(result);

        closeTimer.current = setTimeout(() => {
          contentFormOpenFunction(false);
        }, 1000);

        // Call callback to refresh dashboard
        if (onContentAdded) {
          onContentAdded();
        }
      }
    } catch (e: unknown) {
      console.log("Error:", (e instanceof Error ? e.message : ""));
      setMessage((e instanceof Error ? e.message : "") || "Failed to add content");
    }
  };

  const { theme } = useContext(AuthContext);

  return (
    <div
      className={`${theme === "dark" ? "text-black" : "text-black"} w-full max-w-80 md:w-100 md:max-w-none min-w-0 p-5 rounded-md relative bg-white flex justify-center items-center flex-col`}
    >
      {showClose && (<button
        className="bg-orange-600 rounded-full absolute -right-4 -top-4 p-2 cursor-pointer shadow-orange-500 shadow-xl font-semibold flex justify-center items-center text-white text-4xl"
        aria-label="Close form" onClick={handleClick}
      >
        <X />
      </button>)}
      <div>
        <h1 className="font-advercase text-xl">add something worth keeping</h1>
      </div>
      <form className="w-full flex justify-center items-center flex-col mt-5" onSubmit={event => { event.preventDefault(); void handleSubmit(); }} onReset={event => { event.preventDefault(); resetForm(); }}>
        <Input label="Give it a name.."
          className="text-2xl w-full border-b-2 border-orange-600 outline-0 mb-3 text-center font-garamond font-light text-gray-600"
          type="text"
          placeholder="Give it a name.."
          name="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <Input label="Add your thoughts.."
          type="text"
          name="notes"
          className="text-2xl w-full border-b-2 border-orange-600 outline-0 mb-3 text-center font-garamond font-light text-gray-600"
          placeholder="Add your thoughts.."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <div className="w-full flex justify-center items-center">
          <Link className="text-orange-600" />
          <Input label="link"
            type="text"
            name="link"
            className="text-2xl w-full border-b-2 border-orange-600 outline-0 mb-3 text-center font-garamond font-light text-gray-600"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="Paste a link or source.."
          />
        </div>
        <Input label="tags"
          type="text"
          name="tags"
          value={tags}
          className="text-2xl w-full border-b-2 border-orange-600 outline-0 mb-3 text-center font-garamond font-light text-gray-600"
          onChange={(e) => setTags(e.target.value)}
          placeholder="Tags - work, fun..."
        />

        <div className="flex justify-center w-full my-2 mt-2">
          <p className="font-garamond text-xl">Type : </p>
          <Select label="Content type"
            name="type"
            id="type"
            value={type}
            disabled={uploadContentMutation.isPending || status === "success"}
            onChange={(e) => { setType(e.target.value); if (e.target.value !== "image") clearFile(); }}
            className="text-orange-600 border-2 border-orange-600 px-2 py-1 rounded-md ml-2 cursor-pointer"
          >
            <option value="" disabled>
              Select a type
            </option>
            <option value="instagram">instagram</option>
            <option value="pinterest">pinterest</option>
            <option value="youtube">youtube</option>
            <option value="twitter">twitter</option>
            <option value="spotify">spotify</option>
            <option value="quote">quote</option>
            <option value="image">image</option>
          </Select>
        </div>
        <div className="w-full min-w-0 mt-2">
          <label htmlFor={fileInputId} className="block text-sm font-semibold mb-1">Upload an image</label>
          <input id={fileInputId} ref={fileInput}
            type="file"
            name="file"
            accept={imageTypes.join(",")}
            disabled={uploadContentMutation.isPending || status === "success"}
            className="block w-full min-w-0 max-w-full text-sm text-gray-700 file:min-h-11 file:rounded-md file:border-0 file:bg-orange-100 file:px-3 file:text-orange-800 cursor-pointer"
            onChange={handleFileChange}
          />
          {file && <>
            <div className="flex w-full min-w-0 items-center gap-2 mt-1">
              <span className="min-w-0 flex-1 break-all text-sm">{file.name}</span>
              <button type="button" aria-label="Remove selected image" className="min-w-11 min-h-11 shrink-0 flex items-center justify-center text-orange-700" disabled={uploadContentMutation.isPending} onClick={clearFile}><X size={18} /></button>
            </div>
            <UploadPreview file={file} />
          </>}
        </div>
        <div className="flex justify-center w-full my-2 mt-2">
          <p className="font-garamond text-xl">Sharing : </p>
          <Select label="Sharing"
            name="sharing"
            id="sharing"
            value={sharing}
            onChange={(e) => {
              setSharing(e.target.value);
              console.log("Sharing: ", sharing);
            }}
            className="text-orange-600 border-2 border-orange-600 px-2 py-1 rounded-md ml-2 cursor-pointer"
          >
            <option value="public">public</option>
            <option value="private">private</option>
          </Select>
        </div>
        <button
          className="flex w-full justify-center hover:shadow-orange-500 hover:shadow-xl transition-all duration-100 cursor-pointer bg-orange-600 px-3 py-2 rounded-md text-white mt-3"
          type="submit" disabled={uploadContentMutation.isPending || status === "success"}
        >
          add to your archive
          <ResponsiveImage className="ml-2 w-6 h-6" name="white-logo" sizes="32px" alt="logo" />
        </button>
        {message !== "" && (
          <p
            role={status === "error" ? "alert" : "status"}
            className={`text-center text-sm mt-3 ${
              status === "error"
                ? "text-red-600"
                : "text-green-600"
            }`}
          >
            {message}
          </p>
        )}

      </form>
    </div>
  );
};

export default ContentForm;
