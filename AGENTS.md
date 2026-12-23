<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Working safely on this project

- Work on a branch and open a pull request. Never push to `main` directly.
- `.env` must point to the test database `designseries_test`, never the live `designseries`.
- Never print or commit `.env`, passwords or connection strings.
- After editing `prisma/schema.prisma`, run `npm run db:migrate -- short_name` and commit the new
  folder in `prisma/migrations`. Never use `prisma db push` on the live database.
- Migrations should only add things. Ask a person before any migration that contains DROP.
- Run `npm run lint` and `npm test` before every push.
