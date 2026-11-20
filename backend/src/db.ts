import mongoose from "mongoose";
import { Schema, model } from "mongoose";
import dotenv from "dotenv";

dotenv.config();

mongoose
  .connect(process.env.MONGODB_URI || "")
  .then(() => console.log("Database connected."))
  .catch((err) => console.log("Error in DB: " + err));

const UserSchema = new Schema({
  username: {
    type: String,
    unique: true,
    required: true,
  },
  password: {
    type: String,
    required: true,
    select: false,
  },
  sharedQuote: {
    type: String,
  },
});

const TagSchema = new Schema({
  title: {
    type: String,
    required: true,
    unique: true,
  },
});

const LinkSchema = new Schema({
  hash: {
    type: String,
  },
  userId: {
    type: mongoose.Types.ObjectId,
    ref: "Users",
    unique: true,
  },
  share: {
    type: Boolean,
    req: true,
  },
});

const ContentSchema = new Schema({
  link: String,
  type: {
    type: String,
    enum: [
      "youtube",
      "twitter",
      "instagram",
      "article",
      "spotify",
      "note",
      "quote",
      "default",
      "pinterest",
      "image",
    ],
    default: "default",
  },
  title: String,
  notes: String,
  tags: [{ type: mongoose.Types.ObjectId, ref: "Tags" }],
  userId: {
    type: mongoose.Types.ObjectId,
    ref: "Users",
  },
  imageUrl: String,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  sharing: {
    type: String,
    enum: ["public", "private"],
  },
});

const StarredSchema = new mongoose.Schema({
  contentId: {
    type: mongoose.Types.ObjectId,
    ref: "Content",
  },
  userId: {
    type: mongoose.Types.ObjectId,
    ref: "Users",
  },
});

const CommentSchema = new Schema({
  comment: {
    type: String,
  },
  userId: {
    type: mongoose.Types.ObjectId,
    ref: "Users",
  },
  shareId: {
    type: String,
    ref: "Links",
  },
  createdAt: { type: Date, default: Date.now },
});

const UserModel = model("Users", UserSchema);
const TagModel = model("Tags", TagSchema);
const LinkModel = model("Links", LinkSchema);
const ContentModel = model("Content", ContentSchema);
const StarModel = model("Starred", StarredSchema);
const CommentModel = model("Comment", CommentSchema);

export {
  UserModel,
  ContentModel,
  LinkModel,
  TagModel,
  StarModel,
  CommentModel,
};
