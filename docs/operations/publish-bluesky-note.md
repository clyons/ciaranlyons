# Publish a Bluesky Note

1. Preview the import with `npm run notes:sync -- --actor ciaranlyons.com --limit 1 --dry-run`. Replies and reposts are skipped. If the latest eligible post is outside that window, increase `--limit` until it appears. Match the post ID and date against Bluesky, then rerun without `--dry-run`. The importer skips existing Notes by default, preserving any poster already added. Review the diff and include only the requested Note and its assets.
2. Check the Markdown in `content/notes/` and any downloaded assets under `public/notes/YYYY/MM/DD/<id>/`. Confirm the Note links to the original post and preserves its text, links, and media. The Note's canonical route is `/notes/YYYY/MM/DD/<id>/`.

## Video

The importer downloads the original MP4. The player uses `preload="none"`, so give it a poster to show before playback. With `ffmpeg`, extract a representative frame next to the video. Replace the example paths with the actual paths from the import and adjust the timestamp if needed.

```bash
ffmpeg -ss 0.5 -i 'public/notes/YYYY/MM/DD/<id>/video-1-<cid>.mp4' \
  -frames:v 1 -update 1 'public/notes/YYYY/MM/DD/<id>/video-1-poster.png'
```

Add `"poster":"/notes/YYYY/MM/DD/<id>/video-1-poster.png"` to that video's entry in the Note's `media` frontmatter. Keep the original `src` and other media fields. Include the Markdown, MP4, and poster in the same PR.

After building, serve `dist/` with `npm run preview -- --host 127.0.0.1 --port 4377`. The lightweight `scripts/serve-dist.mjs` does not handle byte ranges, which can prevent playback in Safari and WebKit. If playback stalls, check that a range request to the MP4 returns `206 Partial Content` and a `Content-Range` header.

```bash
curl -fsS -D - -o /dev/null -H 'Range: bytes=0-1' \
  'http://127.0.0.1:4377/notes/YYYY/MM/DD/<id>/video-1-<cid>.mp4'
```

Open the Note's page and confirm the poster appears before Play, the video advances after Play, and seeking works. Repeat in the homepage's **Latest note** card when it shows the imported post. Include Safari or Playwright WebKit in the playback check.

## Publish

Follow the [common validation and PR procedure](./publish-content.md) and the [deployment runbook's social preview checks](./deploy.md#content-social-previews) for the Note's canonical page. Record the poster and playback results in the PR. After merge and a successful production deployment, repeat the poster and playback checks on the live Note and on the homepage if the post is still featured there.
