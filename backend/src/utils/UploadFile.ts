import cloudinary from "../config/cloudinary.js";
import { env } from "../config/env.js";

export const UploadFile = (fileBuffer: Buffer) => {
  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          resource_type: "auto",
          folder: env.CLOUDINARY_FOLDER,
        },
        (error, result) => {
          if (error) {
            reject(error);
          } else {
            resolve(result);
          }
        },
      )
      .end(fileBuffer);
  });
};
