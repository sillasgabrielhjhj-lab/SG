# Alísio — agência de viagens digital

Antes de qualquer alteração leia `PROJECT_STATUS.md` (estado e pendências) e `docs/ENGINEERING.md` (arquitetura e regras obrigatórias).

Comandos: `npm run dev`, `npm run build`, `npx tsc --noEmit`, `npm run lint`, `npm run test:unit`, `npm run test:integration`, `npm run test:e2e`, `npm run db:migrate`, `npm run db:seed`, `npm run jobs:run`.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
