# Archive Bluesky Saved Posts in Links

This ExecPlan is a living document. Keep it aligned with `.agent/PLANS.md`.

## Purpose / Big Picture

Bring Ciaran’s Bluesky Saved Posts into the Links archive. Visitors can recognize Bluesky saves, filter for them in search, and open the original post with its author and context.

## Progress

- [x] (2026-12-08 19:30Z) Confirmed account identity, existing app-password access, and the first bookmark page.
- [x] (2026-12-08 19:37Z) Implemented the importer, source-aware Link identity, archive and detail attribution, and the Pagefind source filter.
- [x] (2026-12-08 19:39Z) Previewed 78 bookmarks and imported 77 public posts. Matched the applied candidates and metadata to the dry run. A second apply found 77 duplicates and left all 77 file checksums intact.
- [x] (2026-12-08 19:40Z) Added importer coverage for cursor pagination, public visibility, permalink aliases, fallback dates, and commentary preservation. Documented the workflow in `docs/operations/import-bluesky-links.md`.
- [x] (2026-12-08 19:43Z) Passed the required repository checks and verified the built archive, search, detail pages, and feeds.

## Surprises & Discoveries

- The authenticated bookmark endpoint returned 50 entries and a cursor on its first page. This confirms access to Saved Posts.
- Pagefind indexes Link source metadata today. The search page needs a control to apply that filter.
- Public `getPosts` omits the top-level view type. The returned record type and author DID identify the post.
- Long handles and hostnames in imported titles exposed narrow-screen overflow at 320 and 390 CSS pixels. The archive and search titles wrap long words to keep their text in view.

## Decision Log

- Decision: Use Bluesky Saved Posts for the backfill, and check public visibility independently.
  Rationale: The handoff specifies Saved Posts by default. An authenticated bookmark view alone does not establish that public readers can open a post.
  Date/Author: 2026-12-08 / Codex
- Decision: Use DID-based post URLs and keep only a plain-text excerpt.
  Rationale: The destination survives handle changes and retains the original author's post, including any external links or media. The local Link preserves the author and both timestamps when available.
  Date/Author: 2026-12-08 / Codex

## Outcomes & Retrospective

The snapshot accounted for 78 bookmarks. The importer created 77 Links dated September 10 through December 7, 2026, and reported one unavailable bookmark. All imported Links had save dates. Desktop and mobile verification confirmed Bluesky attribution and access to the original post across Links and search.

## Context and Orientation

Link Markdown lives in `content/links/`. The Feedly import pattern is `scripts/sync-feedly-links.mjs`. The site reads Link metadata through `src/lib/content.ts`. The archive uses `src/components/LinkList.astro` and `src/components/LinksIndexPage.astro`. Link details at `src/pages/links/[year]/[month]/[day]/[slug].astro` set the source Pagefind indexes. The search UI is `src/pages/search.astro`.

## Plan of Work

1. Add a local importer that authenticates to the account’s personal data server, exhausts the bookmark cursor, and resolves eligible URIs through the unauthenticated Bluesky API. Produce a report under `.context/` before applying. Use the stable AT URI, the post’s repository identifier and record key, to build a deterministic slug and permalink.
2. Add source-aware Link identity and propagate Bluesky attribution into archive rows, detail pages, and Link search.
3. Backfill eligible records, confirm reruns preserve existing files, and verify the built site alongside a legacy Feedly entry.

## Concrete Steps

Run from the repository root:

    node --env-file=.env.local scripts/sync-bluesky-links.mjs --dry-run
    node --env-file=.env.local scripts/sync-bluesky-links.mjs --apply
    npm test
    npm run lint
    npx tsc --noEmit
    npm run build
    npm run links:validate-artifact

Only the import needs the Bluesky app password. Review the private dry-run report before applying it.

For repeat imports and credential setup, see `docs/operations/import-bluesky-links.md`.

## Validation and Acceptance

Confirm the importer accounts for every fetched bookmark and reports duplicate, unavailable, and fallback-dated records. Verify the built archive and detail page link directly to the Bluesky post. Filter a query by Bluesky in search and confirm its result points to the dated detail page. Check existing Feedly content, bounded archive pagination, and feed limits.

The following passed from the repository root:

- `npm test` passed 203 tests.
- `npm run lint` and `npx tsc --noEmit` passed.
- `env -u ATPROTO_APP_PASSWORD -u BSKY_APP_PASSWORD npm run build` generated the static site and Pagefind index.
- `npm run links:validate-artifact` counted 2,710 Link detail pages and 1,419 archive pages, with a maximum of 50 rows per archive page and 50 Links in each feed.
- All 77 built detail pages included their original post URL and Bluesky search metadata. The December 7 BrightSaver entry appeared in both feeds.
- Playwright passed 36 focused desktop and mobile checks against `dist/`, including search filter persistence, the BrightSaver entry, legacy Feedly attribution, pagination with JavaScript disabled, and no archive overflow at 320 pixels. The first-viewport Links snapshots reflect the imported content.

The full Playwright run passed 112 tests and failed 14. All 14 failures reproduced against a fresh `origin/main` build using the same local browser. They cover the Found Quote type study, Projects card copy, and snapshots for Home, Writing, Notes, Found Quotes, and TILs.

## Idempotence and Recovery

Deduplicate by AT URI and normalized post permalink. Reserve destination files without overwriting existing content. After a partial write, rerun the importer to pick up missing files. The import is additive and can be reverted through Git.

## Artifacts and Notes

The dry-run and latest apply reports are `.context/bluesky-links-preview.json` and `.context/bluesky-links-applied.json`. The latest report records the zero-write rerun. Both files stay in the gitignored workspace directory.

## Interfaces and Dependencies

The importer uses the Bluesky bookmark and public post endpoints, existing Node.js dependencies, and the repository’s Link frontmatter. Legacy Markdown uses its Feedly identity. Bluesky Markdown uses `source: Bluesky` and `blueskyUri`.

## Change Log

- 2026-12-08: Created the plan from the repository template.
- 2026-12-08: Recorded live import results, idempotence, static artifact checks, and desktop and mobile browser verification.
