# Import Bluesky Saved Posts

The importer reads the private Saved Posts collection for `@ciaranlyons.com` and checks each visible bookmark against Bluesky’s unauthenticated post API. It writes one Markdown file per public post in `content/links/`. Each Link points to the original post, even when the post contains an external link.

## Preview and apply

Provide the account’s app password as `ATPROTO_APP_PASSWORD` or `BSKY_APP_PASSWORD` in the process environment. If the password is already in the repo’s local environment file, Node can load it without exposing its value in the command.

```sh
node --env-file=.env.local scripts/sync-bluesky-links.mjs --dry-run
```

With the password already exported, run `npm run links:sync-bluesky`. The default is a dry run.

Review `.context/bluesky-links-preview.json` for new entries, duplicates, unavailable or blocked posts, and date fallbacks. Keep reports in gitignored `.context/` because they describe a private collection.

```sh
node --env-file=.env.local scripts/sync-bluesky-links.mjs --apply
node --env-file=.env.local scripts/sync-bluesky-links.mjs --dry-run
```

Apply fetches the current collection and records the result in `.context/bluesky-links-applied.json`. Compare it with the preview. An unchanged collection should yield zero new entries on the next run. The importer matches the original AT URI or a normalized post permalink and preserves existing Markdown and commentary. After a partial write, rerun the import to create the remaining files.

The Link’s archive date uses the bookmark timestamp when available, then the original post’s timestamp, then the import date. The original timestamp is stored as `publishedAt` when available. Site builds read the Markdown directly and require no Bluesky credentials.
