/* eslint-disable react-refresh/only-export-components -- This module exports API service functions. */
import { authFetch } from "./authFetch";
import { BACKEND_URL } from "../config/config";

export async function FetchContentService(token: string) {
  const result = await authFetch(BACKEND_URL + "/content", {
    headers: {
      Authorization: token,
    },
    method: "GET",
  });

  const data = await result.json();

  return data.contents;
}

interface UploadContentProps {
  token: string;
  formData: FormData;
}

export async function UploadContentService({
  token,
  formData,
}: UploadContentProps) {
  const result = await authFetch(BACKEND_URL + "/content", {
    headers: {
      Authorization: token,
    },
    body: formData,
    method: "POST",
  });

  const data = await result.json();

  if (Array.isArray(data.message)) {
    const errorMessage = data.message
      .map((err: { message: string }) => err.message)
      .join(", ");

    throw new Error(errorMessage);
  }

  if (!result.ok) {
    throw new Error(data.message || "Error uploading content");
  }

  return data.message;
}

interface DeleteContentProps {
  token: string;
  contentId: string;
}
interface UpdateContentProps {
  title?: string;
  link?: string;
  type?: string;
  notes?: string;
  tags?: string[];
}
export async function UpdateContentService(
  contentId: string,
  token: string,
  data: UpdateContentProps,
) {
  // Filter out empty values to avoid validation errors
  const filteredData: UpdateContentProps = {};
  if (data.title?.trim()) filteredData.title = data.title.trim();
  if (data.link?.trim()) filteredData.link = data.link.trim();
  if (data.type?.trim()) filteredData.type = data.type.trim();
  if (data.notes?.trim()) filteredData.notes = data.notes.trim();
  if (data.tags && data.tags.length > 0) filteredData.tags = data.tags;

  const res = await authFetch(BACKEND_URL + `/content/${contentId}`, {
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(filteredData),
    method: "PUT",
  });

  const returnedData = await res.json();

  // Handle server errors first
  if (!res.ok) {
    throw new Error(
      returnedData.message ||
        returnedData.errors?.[0]?.message ||
        "Error updating content",
    );
  }

  // Handle validation errors - backend returns either "message" or "errors"
  if (Array.isArray(returnedData.message)) {
    const errorMessages = returnedData.message
      .map((err: { message: string }) => err.message)
      .join(", ");
    throw new Error(errorMessages);
  }

  // Handle validation errors in "errors" field (if backend uses that format)
  if (Array.isArray(returnedData.errors)) {
    const errorMessages = returnedData.errors
      .map((err: { message: string }) => err.message)
      .join(", ");
    throw new Error(errorMessages);
  }

  return returnedData.message || "Content updated successfully";
}

interface DeleteContentProps {
  token: string;
  contentId: string;
}

export async function DeleteContentService({
  token,
  contentId,
}: DeleteContentProps) {
  const result = await authFetch(BACKEND_URL + `/content/${contentId}`, {
    headers: {
      Authorization: token,
    },
    method: "DELETE",
  });

  const data = await result.json();
  return data.message;
}

interface ShareContentProps {
  token: string;
  shareValue: boolean;
}

export async function SetSharedBrainService({
  token,
  shareValue,
}: ShareContentProps) {
  const res = await authFetch(BACKEND_URL + "/brain/share", {
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ share: shareValue }),
    method: "POST",
  });

  const data = await res.json();

  return data;
}

export async function GetSharedContent(shareId: string | undefined) {
  const res = await authFetch(BACKEND_URL + `/brain/${shareId}`, {
    method: "GET",
  });

  const data = await res.json();

  return data;
}

export async function StarContent(contentId: string, token: string) {
  const res = await authFetch(BACKEND_URL + `/star/${contentId}`, {
    method: "POST",
    headers: {
      Authorization: token,
    },
  });

  const data = await res.json();

  return data.message;
}

export async function GetStarredContent(token: string) {
  const res = await authFetch(BACKEND_URL + "/star", {
    headers: {
      Authorization: token,
    },
    method: "GET",
  });

  const data = await res.json();

  const theContent = data.starredPosts.map((post: { contentId: {
    _id: string; userId: string; type: string; title: string; tags: string[];
    sharing: "public" | "private"; link: string; notes: string;
    imageUrl: string; createdAt: string;
  } }) => post.contentId);
  return theContent;
}

export async function UpdateUsername(newUsername: string, token: string) {
  const res = await authFetch(BACKEND_URL + "/user", {
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
    method: "PUT",
    body: JSON.stringify({ username: newUsername }),
  });

  // Check if response is OK first
  if (!res.ok) {
    throw new Error(`Server error: ${res.status} ${res.statusText}`);
  }

  const data = await res.json();

  return data;
}

export async function ChatWithAI(token: string, question: string) {
  const res = await authFetch(BACKEND_URL + "/chat-ai", {
    method: "POST",
    body: JSON.stringify({ question }),
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
  });

  const data = await res.json();

  return data;
}

export async function MakeContentPublic(token: string, contentId: string) {
  const res = await authFetch(BACKEND_URL + "/brain/make-public", {
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ contentId }),
    method: "POST",
  });

  const data = await res.json();
  return data.message;
}

export async function postComment(
  token: string,
  shareId: string,
  comment: string,
) {
  const res = await authFetch(BACKEND_URL + `/comments/${shareId}`, {
    method: "POST",
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ comment }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.message || "Error posting comment");
  }

  return data;
}

export async function fetchComments(token: string, shareId: string) {
  const res = await authFetch(BACKEND_URL + `/comments/${shareId}`, {
    method: "GET",
    headers: {
      Authorization: token,
    },
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.message || "Error fetching comments");
  }

  return data;
}

export async function UpdatePassword(
  token: string,
  oldPassword: string,
  newPassword: string,
) {
  const res = await authFetch(BACKEND_URL + "/password", {
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
    method: "PUT",
    body: JSON.stringify({ oldPassword, newPassword }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.message || "Error updating password");
  }

  return data;
}

export async function UpdateSharedQuote(token: string, sharedQuote: string) {
  const res = await authFetch(BACKEND_URL + "/user/quote", {
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
    method: "PUT",
    body: JSON.stringify({ sharedQuote }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.message || "Error updating shared quote");
  }

  return data;
}
