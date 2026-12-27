import { expect, it, vi } from "vitest";
import { api, createUser, models } from "./helpers.js";
it.each([{}, { question: "" }, { question: "   " }, { question: "x".repeat(501) }, { question: 42 }])(
  "rejects an invalid chat question", async (body) => {
    const { token } = await createUser();
    const { model } = await import("../src/config/gemini.js");
    const response = await api.post("/api/v1/chat-ai").set("Authorization", token).send(body).expect(400);
    expect(response.body.error.code).toBe("validation");
    expect(model.generateContent).not.toHaveBeenCalled();
  },
);
it.each([
  ["title", { title: "Sourdough hydration" }, "Sourdough hydration"],
  ["description", { description: "All about sourdough" }, "example.com"],
  ["siteName", { siteName: "Sourdough Weekly" }, "example.com"],
])("finds a link-only item by its fetched %s and prompts with its display title", async (_field, meta, title) => {
  const { user, token } = await createUser(); const other = await createUser("other");
  await models.ContentModel.create({ userId: user._id, title: "", type: "article", link: "https://example.com/a", meta });
  await models.ContentModel.create({ userId: user._id, title: "Unrelated", type: "article", link: "https://example.com/b" });
  await models.ContentModel.create({ userId: other.user._id, title: "Foreign sourdough", type: "note" });
  const { model } = await import("../src/config/gemini.js");
  vi.mocked(model.generateContent).mockClear();
  vi.mocked(model.generateContent).mockResolvedValueOnce({ response: { text: () => "Found it." } } as never);
  await api.post("/api/v1/chat-ai").set("Authorization", token).send({ question: "sourdough" }).expect(200);
  expect(model.generateContent).toHaveBeenCalledOnce();
  const prompt = JSON.stringify(vi.mocked(model.generateContent).mock.calls[0]![0]);
  expect(prompt).toContain(`Title: ${title}\\n`);
  expect(prompt).not.toContain("Unrelated"); expect(prompt).not.toContain("Foreign");
});
