import { expect, it } from "vitest";
import { api, createUser } from "./helpers.js";
it.each([{}, { question: "" }, { question: "   " }, { question: "x".repeat(501) }, { question: 42 }])(
  "rejects an invalid chat question", async (body) => {
    const { token } = await createUser();
    const { model } = await import("../src/config/gemini.js");
    const response = await api.post("/api/v1/chat-ai").set("Authorization", token).send(body).expect(400);
    expect(response.body.error.code).toBe("validation");
    expect(model.generateContent).not.toHaveBeenCalled();
  },
);
