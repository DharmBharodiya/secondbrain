import ResponsiveImage from "./ResponsiveImage";
import { Input, Select, Textarea } from "./ui/Fields";
import IntentFields from "./ui/IntentFields";
import { intentChanges, type IntentValue } from "../lib/intents";
import { useContext, useState } from "react";
import { AuthContext } from "../Context/AuthContext";
import { Link, X } from "lucide-react";
import { useUpdateContent } from "../hooks/useContentQueries";

interface EditContentProps {
  showClose?: boolean;
  handleClick: () => void;
  onContentAdded?: () => void;
  contentFormOpenFunction: (value: boolean) => void;
}

const EditContent = ({
  handleClick, showClose = true,
  onContentAdded,
  contentFormOpenFunction,
}: EditContentProps) => {
  const { editData, token } = useContext(AuthContext);

  const tagsJoinedString = editData.tags.map((tag) => tag.title).join(", ");

  const [title, setTitle] = useState<string>(editData.title);
  const [type, setType] = useState<string>(editData.type);
  const [notes, setNotes] = useState<string>(editData.notes ?? "");
  const [link, setLink] = useState<string>(editData.link ?? "");
  const [tags, setTags] = useState<string>(tagsJoinedString);
  const [purpose, setPurpose] = useState<IntentValue>({ intent: editData.intent ?? null, why: editData.why ?? "" });
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"success" | "error">("error");

  const editContentMutation = useUpdateContent();

  const tagsSorted = () => {
    const newTags = tags
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => tag !== "");
    return newTags;
  };

  const handleSubmit = async () => {
    if (editContentMutation.isPending) return;
    setStatus("error");
    // Validate title
    if (!title.trim() && !link.trim() && !editData.imageUrl) {
      setMessage("Please enter a title");
      return;
    }


    const separatedTagsArray = tagsSorted();
    // console.log("tagsjoine: ", tagsJoined);
    console.log("tagsjoinedstring: ", tagsJoinedString);
    console.log("Separated tags:", separatedTagsArray);
    console.log("Original tags:", tags);

    try {
      if (token) {
        const result = await editContentMutation.mutateAsync({
          contentId: editData._id,
          token: token,
          data: {
            ...(title.trim() ? { title: title.trim() } : {}),
            link: link.trim() || null,
            type: type.trim(),
            tags: separatedTagsArray.length ? separatedTagsArray : null,
            notes: notes.trim() || null,
            ...intentChanges(editData, purpose),
          },
        });

        setStatus("success");
        setMessage(result);


        // Reset form fields
        setTitle("");
        setType("");
        setLink("");
        setTags("");
        setNotes("");

        setTimeout(() => {
          contentFormOpenFunction(false);
        }, 1000);

        // Call callback to refresh dashboard
        if (onContentAdded) {
          onContentAdded();
        }
      }
    } catch (e: unknown) {
      console.log("Error:", (e instanceof Error ? e.message : ""));
      setMessage((e instanceof Error ? e.message : "") || "Failed to update content");
    }
  };

  return (
    <div className="w-full p-5 rounded-md relative bg-white flex justify-center items-center flex-col">
      {showClose && (<button
        className="bg-orange-600 rounded-full absolute -right-4 -top-4 p-2 cursor-pointer shadow-orange-500 shadow-xl font-semibold flex justify-center items-center text-white text-4xl"
        aria-label="Close form" onClick={handleClick}
      >
        <X />
      </button>)}
      <div>
        <h1 className="font-advercase text-xl">add something worth keeping</h1>
      </div>
      <form className="w-full flex justify-center items-center flex-col mt-5" onSubmit={event => { event.preventDefault(); void handleSubmit(); }}>
        <Input label="Give it a name.."
          className="text-2xl w-full border-b-2 border-orange-600 outline-0 mb-3 text-center font-garamond font-light text-gray-600"
          type="text"
          placeholder="Give it a name.."
          name="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <Textarea label="Add your thoughts.."
          rows={3} maxLength={5000}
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
        <IntentFields value={purpose} onChange={setPurpose} disabled={editContentMutation.isPending} />
        <div className="flex justify-center w-full my-2 mt-2">
          <p className="font-garamond text-xl">Type : </p>
          <Select label="Content type"
            name="type"
            id="type"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="text-orange-700 border-2 border-orange-600 px-2 py-1 rounded-md ml-2 cursor-pointer"
          >
            <option value="instagram">instagram</option>
            <option value="pinterest">pinterest</option>
            <option value="youtube">youtube</option>
            <option value="twitter">twitter</option>
            <option value="spotify">spotify</option>
            <option value="quote">quote</option>
            <option value="image">image</option>
            <option value="note">note</option>
            <option value="article">article</option>
            <option value="default">default</option>
          </Select>
        </div>
        <button
          className="flex w-full justify-center hover:shadow-orange-500 hover:shadow-xl transition-all duration-100 cursor-pointer bg-accent-fill px-3 py-2 rounded-md text-on-accent mt-3"
          type="submit" disabled={editContentMutation.isPending}
        >
          update your neuron
          <ResponsiveImage className="ml-2 w-6 h-6" name="white-logo" sizes="32px" alt="logo" />
        </button>
        {message !== "" && (
          <p
            className={`text-center text-sm mt-3 ${
              status === "error"
                ? "text-red-600"
                : "text-green-700"
            }`}
          >
            {message}
          </p>
        )}

        {/* {title.length <= 0 && (
          <p className="text-red-600">Please enter title</p>
        )} */}
      </form>
    </div>
  );
};

export default EditContent;
