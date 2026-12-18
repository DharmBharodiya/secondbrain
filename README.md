# Archive

Archive is a personal knowledge library for collecting links, images and quotes, finding them again through search, and asking AI about saved items. Rich previews and public boards turn a collection into something you can revisit and share. Built with React, TypeScript and Express. [Live app](https://secondbrain-mocha.vercel.app) · **Demo: create an account.**

## What you can do

- Save links, images and quotes with live previews.
- Search saved titles, notes, links and tag names.
- Star items in your own collection.
- Share a public board with comments; anyone can read, signed-in visitors can comment.
- Ask AI about your saved items.
- Export your content, stars, board settings and profile as JSON.

## Architecture

```mermaid
flowchart LR
  UI["React / Vite · Vercel"] -->|HTTPS JSON / Bearer JWT| API["Express · Render"]
  API --> DB["MongoDB Atlas"]
  API --> Images["Cloudinary"]
  API --> AI["Gemini"]
```

The browser calls the API; database and provider credentials stay on the backend. Hosting configuration: [Render Blueprint](render.yaml), [Vercel SPA routing](frontend/vercel.json), and [release environment notes](docs/RELEASE.md).
