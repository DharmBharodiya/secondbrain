// Shared by the schema and migration 018.
export const colorIndex = { name: "content_owner_colors_created", key: { userId: 1, colorBuckets: 1, createdAt: -1 } } as const;
