import assert from 'node:assert/strict'
import { appendFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import matter from 'gray-matter'
import { applyImport, collectBookmarks, fetchPublicPosts, planImport } from './sync-bluesky-links.mjs'

const accountDid = 'did:plc:bi2irbzgh2fzqvuuewkju2xf'
const authorDid = 'did:plc:publicauthor'
const importedAt = '2026-12-08T18:00:00.000Z'
const publishedAt = '2026-11-29T23:30:00.000Z'
const savedAt = '2026-12-01T00:30:00.000Z'

function bookmark(key, itemType = 'app.bsky.feed.defs#postView') {
  return {
    subject: { uri: `at://${authorDid}/app.bsky.feed.post/${key}` },
    createdAt: savedAt,
    item: { $type: itemType },
  }
}

function post(saved, createdAt = publishedAt) {
  return {
    uri: saved.subject.uri,
    author: { did: authorDid, handle: 'example.bsky.social', displayName: 'Example Author' },
    record: { $type: 'app.bsky.feed.post', text: 'A saved thought.\nhttps://example.com/article', createdAt },
  }
}

test('authenticates as the archive account and follows every bookmark cursor', async () => {
  const saves = [bookmark('first'), bookmark('second')]
  const cursors = []
  async function fetchMock(request, options) {
    const url = new URL(request)
    assert.equal(options.redirect, 'error')
    if (url.hostname === 'plc.directory') {
      assert.equal(url.pathname, `/${accountDid}`)
      return Response.json({
        id: accountDid,
        alsoKnownAs: ['at://ciaranlyons.com'],
        service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example.com' }],
      })
    }
    assert.equal(url.hostname, 'pds.example.com')
    if (url.pathname === '/xrpc/com.atproto.server.createSession') {
      assert.equal(options.method, 'POST')
      assert.deepEqual(JSON.parse(options.body), { identifier: accountDid, password: 'fixture-password' })
      return Response.json({ did: accountDid, accessJwt: 'fixture-token' })
    }
    assert.equal(url.pathname, '/xrpc/app.bsky.bookmark.getBookmarks')
    assert.equal(options.headers.authorization, 'Bearer fixture-token')
    const cursor = url.searchParams.get('cursor')
    cursors.push(cursor)
    if (!cursor) return Response.json({ bookmarks: [saves[0]], cursor: 'next page' })
    return Response.json({ bookmarks: [saves[1]] })
  }
  assert.deepEqual(await collectBookmarks('fixture-password', fetchMock), saves)
  assert.deepEqual(cursors, [null, 'next page'])
})

test('includes only publicly resolved post views and keeps the post as the destination', async () => {
  const visible = bookmark('visible')
  const missing = bookmark('missing')
  const blocked = bookmark('blocked', 'app.bsky.feed.defs#blockedPost')
  const unavailable = bookmark('unavailable', 'app.bsky.feed.defs#notFoundPost')
  const saves = [visible, missing, blocked, unavailable, visible]
  const posts = await fetchPublicPosts(saves, async (url, options) => {
    assert.equal(url.origin, 'https://public.api.bsky.app')
    assert.equal(url.pathname, '/xrpc/app.bsky.feed.getPosts')
    assert.deepEqual(url.searchParams.getAll('uris'), [visible.subject.uri, missing.subject.uri])
    assert.equal(options.headers, undefined)
    return Response.json({ posts: [post(visible)] })
  })
  const [first, ...remaining] = planImport(saves, posts, importedAt)
  assert.equal(first.action, 'new')
  assert.equal(first.link.targetUrl, `https://bsky.app/profile/${authorDid}/post/visible`)
  assert.equal(first.link.description, 'A saved thought.')
  assert.equal(first.link.author, 'Example Author @example.bsky.social')
  assert.equal(first.link.date, '2026-12-01')
  assert.equal(first.link.savedAt, savedAt)
  assert.equal(first.link.publishedAt, publishedAt)
  assert.deepEqual(remaining.map((item) => item.reason ?? item.action), [
    'unavailable-in-public-api', 'blocked', 'unavailable-in-saved-posts', 'duplicate',
  ])
})

test('falls back to post then import dates and recognizes existing permalink variants', () => {
  const saves = [bookmark('legacy'), bookmark('fallback'), bookmark('undated')]
  delete saves[1].createdAt
  saves[2].createdAt = 'invalid'
  const posts = new Map(saves.map((saved, index) => [saved.subject.uri, post(saved, index === 2 ? 'invalid' : publishedAt)]))
  const existing = [
    { file: 'legacy.md', targetUrl: 'http://www.bsky.app/profile/EXAMPLE.bsky.social/post/legacy/?utm_source=test#post' },
  ]
  const [legacy, fallback, undated] = planImport(saves, posts, importedAt, existing)
  assert.equal(legacy.action, 'duplicate')
  assert.equal(legacy.file, 'legacy.md')
  assert.equal(fallback.link.dateSource, 'published')
  assert.equal(fallback.link.date, '2026-11-29')
  assert.equal(undated.link.dateSource, 'imported')
  assert.equal(undated.link.date, '2026-12-08')
})

test('replanning or applying a stale import preserves existing Markdown and commentary', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'bluesky-links-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const saved = bookmark('repeat')
  const posts = new Map([[saved.subject.uri, post(saved)]])
  const first = planImport([saved], posts, importedAt)
  const replay = planImport([saved], posts, importedAt)
  await applyImport(directory, first)
  const filename = path.join(directory, first[0].file)
  await appendFile(filename, '\nPersonal commentary.\n')
  const original = await readFile(filename, 'utf8')
  const { data } = matter(original)
  assert.equal(data.source, 'Bluesky')
  assert.equal(data.blueskyUri, saved.subject.uri)
  assert.equal(planImport([saved], posts, importedAt, [{ ...data, file: first[0].file }])[0].action, 'duplicate')
  await applyImport(directory, replay)
  assert.equal(replay[0].action, 'duplicate')
  assert.equal(await readFile(filename, 'utf8'), original)
})
