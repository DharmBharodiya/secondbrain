// Shared by the schema and migration 010. MongoDB allows one text index per collection.
// The owner prefix means a query only ever scans its caller's part of the index.
export const contentTextIndex = {
  name: "content_text",
  key: {
    userId: 1, title: "text", why: "text", notes: "text", "meta.title": "text", tagNames: "text", "meta.description": "text", "meta.siteName": "text",
  },
  weights: { title: 10, why: 5, notes: 5, "meta.title": 5, tagNames: 5, "meta.description": 2, "meta.siteName": 1 },
} as const;
