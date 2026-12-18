import cloudinary from "../config/cloudinary.js";
import { env } from "../config/env.js";
import type { UploadApiResponse } from "cloudinary";

export const UploadFile = (fileBuffer: Buffer) => {
  return new Promise<UploadApiResponse>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          resource_type: "auto",
          folder: env.CLOUDINARY_FOLDER,
        },
        (error, result) => {
          if (error) {
            reject(error);
          } else if (result) {
            resolve(result);
          } else {
            reject(new Error("Image upload returned no metadata"));
          }
        },
      )
      .end(fileBuffer);
  });
};
