import multer from "multer";
import { env } from "../config/env.js";

export const imageMimeTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: { fileSize: env.UPLOAD_MAX_BYTES, files: 1, fields: 20 },
  fileFilter: (_req, file, callback) => {
    if (imageMimeTypes.has(file.mimetype)) callback(null, true);
    else callback(new multer.MulterError("LIMIT_UNEXPECTED_FILE"));
  },
});

export default upload;
