import { randomUUID } from 'node:crypto'
import { link as linkFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import matter from 'gray-matter'
import { blueskyPostUriParts } from '../src/lib/bluesky-post-uri.ts'
import { validateTimestamp } from '../src/lib/content-validation.ts'
import { linkMarkdown, stableLinkSlug } from './sync-feedly-links.mjs'

const accountDid = 'did:plc:bi2irbzgh2fzqvuuewkju2xf'
const accountHandle = 'ciaranlyons.com'
const publicApi = 'https://public.api.bsky.app/xrpc/'
const postType = 'app.bsky.feed.post'
const postViewType = 'app.bsky.feed.defs#postView'

async function requestJson(fetchImpl, url, label, options = {}) {
  try {
    const response = await fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15_000) })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`HTTP ${response.status}`)
    }
    return await response.json()
  } catch (error) {
    const message = /^HTTP \d{3}$/.test(error.message) ? error.message : 'network or invalid JSON response'
    throw new Error(`Bluesky ${label} failed (${message})`)
  }
}

export async function collectBookmarks(password, fetchImpl = fetch) {
  if (!password || password.startsWith('op://')) throw new Error('Provide a resolved ATPROTO_APP_PASSWORD or BSKY_APP_PASSWORD in the process environment')
  const identity = await requestJson(fetchImpl, `https://plc.directory/${accountDid}`, 'identity lookup')
  if (identity.id !== accountDid || !identity.alsoKnownAs?.includes(`at://${accountHandle}`)) {
    throw new Error('Bluesky DID document does not match the archive account')
  }
  const endpoint = identity.service?.find((service) => service.id === '#atproto_pds' && service.type === 'AtprotoPersonalDataServer')?.serviceEndpoint
  const pds = URL.canParse(endpoint) ? new URL(endpoint) : undefined
  if (!pds || pds.protocol !== 'https:' || pds.href !== `${pds.origin}/`) {
    throw new Error('Bluesky DID document must identify a credential-free HTTPS PDS origin')
  }

  const session = await requestJson(fetchImpl, new URL('/xrpc/com.atproto.server.createSession', pds), 'authentication', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: accountDid, password }),
  })
  if (session.did !== accountDid || typeof session.accessJwt !== 'string' || !session.accessJwt) {
    throw new Error('Bluesky session does not match the archive account')
  }

  const bookmarks = []
  const seenCursors = new Set()
  let cursor
  do {
    const url = new URL('/xrpc/app.bsky.bookmark.getBookmarks', pds)
    url.searchParams.set('limit', '50')
    if (cursor) url.searchParams.set('cursor', cursor)
    const page = await requestJson(fetchImpl, url, 'Saved Posts request', {
      headers: { authorization: `Bearer ${session.accessJwt}` },
    })
    if (!Array.isArray(page.bookmarks)) throw new Error('Bluesky Saved Posts response is missing its bookmarks array')
    bookmarks.push(...page.bookmarks)
    cursor = page.cursor
    if (cursor && (typeof cursor !== 'string' || seenCursors.has(cursor))) {
      throw new Error('Bluesky Saved Posts returned an invalid or repeated cursor')
    }
    if (cursor) seenCursors.add(cursor)
  } while (cursor)

  return bookmarks
}

export async function fetchPublicPosts(bookmarks, fetchImpl = fetch) {
  const uris = [...new Set(bookmarks.flatMap((bookmark) => {
    const uri = bookmark?.subject?.uri
    return bookmark?.item?.$type === postViewType && blueskyPostUriParts(uri) ? [uri] : []
  }))]
  const posts = new Map()
  for (let index = 0; index < uris.length; index += 25) {
    const batch = uris.slice(index, index + 25)
    const url = new URL('app.bsky.feed.getPosts', publicApi)
    for (const uri of batch) url.searchParams.append('uris', uri)
    const page = await requestJson(fetchImpl, url, 'public post lookup')
    if (!Array.isArray(page.posts)) throw new Error('Bluesky public response is missing its posts array')
    for (const post of page.posts) {
      if (batch.includes(post?.uri)) posts.set(post.uri, post)
    }
  }
  return posts
}

function compactText(value) {
  return typeof value === 'string' ? value.replace(/[\s\p{Cc}]+/gu, ' ').trim() : ''
}

function excerpt(text, maximum) {
  const characters = Array.from(text)
  if (characters.length <= maximum) return text
  const clipped = characters.slice(0, maximum - 1).join('')
  const boundary = clipped.lastIndexOf(' ')
  return `${boundary > maximum / 2 ? clipped.slice(0, boundary) : clipped.trimEnd()}…`
}

function timestamp(value) {
  try {
    return new Date(validateTimestamp(value, 'Bluesky post', 'timestamp')).toISOString()
  } catch {
    return undefined
  }
}

function permalinkKey(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return undefined
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || !['bsky.app', 'www.bsky.app'].includes(url.host) || url.username || url.password) return undefined
  const parts = /^\/profile\/([^/]+)\/post\/([^/]+)\/?$/.exec(url.pathname)
  if (!parts) return undefined
  try {
    const actor = decodeURIComponent(parts[1])
    const rkey = decodeURIComponent(parts[2])
    if (!/^[A-Za-z0-9._:%-]+$/.test(actor) || !/^[A-Za-z0-9._~:-]+$/.test(rkey)) return undefined
    return `${actor.startsWith('did:') ? actor : actor.toLowerCase()}/${rkey}`
  } catch {
    return undefined
  }
}

async function existingLinks(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  return Promise.all(entries.filter((entry) => entry.isFile() && entry.name.endsWith('.md')).map(async ({ name }) => {
    const { data } = matter(await readFile(path.join(directory, name), 'utf8'))
    return { ...data, file: name }
  }))
}

export function planImport(bookmarks, posts, importedAt, existing = []) {
  const seenUris = new Map(existing.filter((entry) => blueskyPostUriParts(entry.blueskyUri)).map((entry) => [entry.blueskyUri, entry.file]))
  const seenPermalinks = new Map(existing.map((entry) => [permalinkKey(entry.targetUrl), entry.file]).filter(([key]) => key))
  const occupied = new Set(existing.map((entry) => entry.file))
  return bookmarks.map((bookmark) => {
    const uri = bookmark?.subject?.uri
    const parts = blueskyPostUriParts(uri)
    if (!parts) return { action: 'unavailable', reason: 'invalid-post-uri' }
    if (bookmark.item?.$type === 'app.bsky.feed.defs#blockedPost') return { action: 'unavailable', uri, reason: 'blocked' }
    if (bookmark.item?.$type !== postViewType) return { action: 'unavailable', uri, reason: 'unavailable-in-saved-posts' }

    const post = posts.get(uri)
    if (!post || post.author?.did !== parts.did || post.record?.$type !== postType || typeof post.record.text !== 'string') {
      return { action: 'unavailable', uri, reason: 'unavailable-in-public-api' }
    }
    const { did, rkey } = parts
    const targetUrl = `https://bsky.app/profile/${did}/post/${rkey}`
    const permalink = permalinkKey(targetUrl)
    const handle = /^[a-z0-9.-]+$/i.test(post.author.handle ?? '') && post.author.handle !== 'handle.invalid'
      ? post.author.handle.toLowerCase()
      : undefined
    const handlePermalink = handle ? `${handle}/${rkey}` : undefined
    const savedAt = timestamp(bookmark.createdAt)
    const publishedAt = timestamp(post.record.createdAt)
    const dateSource = savedAt ? 'saved' : publishedAt ? 'published' : 'imported'
    const duplicate = seenUris.get(uri) ?? seenPermalinks.get(permalink) ?? seenPermalinks.get(handlePermalink)
    if (duplicate) return { action: 'duplicate', uri, targetUrl, file: duplicate, dateSource }

    const slug = stableLinkSlug('bluesky', uri)
    const file = `${slug}.md`
    if (occupied.has(file)) throw new Error(`Bluesky Link filename is already in use: ${file}`)
    occupied.add(file)
    seenUris.set(uri, file)
    seenPermalinks.set(permalink, file)
    if (handlePermalink) seenPermalinks.set(handlePermalink, file)

    // The post is plain text. Keep its words and leave external destinations on Bluesky.
    const text = compactText(post.record.text.replace(/https?:\/\/\S+/gi, ''))
    const name = compactText(post.author.displayName)
    const author = [name, handle && `@${handle}`].filter(Boolean).join(' ') || did
    return {
      action: 'new',
      file,
      link: {
        source: 'Bluesky',
        blueskyUri: uri,
        title: excerpt(text, 100) || `Bluesky post by ${author}`,
        description: excerpt(text, 320),
        author,
        targetUrl,
        date: (savedAt ?? publishedAt ?? importedAt).slice(0, 10),
        dateSource,
        savedAt,
        publishedAt,
        tags: [],
      },
    }
  })
}

async function writeTemporaryFile(destination, contents, install) {
  const temporary = `${destination}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, contents, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    await install(temporary, destination)
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function applyImport(directory, actions) {
  for (const item of actions) {
    if (item.action !== 'new') continue
    const destination = path.join(directory, item.file)
    try {
      await writeTemporaryFile(destination, linkMarkdown(item.link), linkFile)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      const { data } = matter(await readFile(destination, 'utf8'))
      if (data.blueskyUri !== item.link.blueskyUri) throw error
      actions[actions.indexOf(item)] = {
        action: 'duplicate',
        uri: item.link.blueskyUri,
        targetUrl: item.link.targetUrl,
        file: item.file,
        dateSource: item.link.dateSource,
      }
    }
  }
}

async function main() {
  const { values } = parseArgs({
    options: { 'dry-run': { type: 'boolean' }, apply: { type: 'boolean' } },
  })
  if (values['dry-run'] && values.apply) throw new Error('Choose either --dry-run or --apply')
  const directory = path.resolve('content/links')
  const bookmarks = await collectBookmarks(process.env.ATPROTO_APP_PASSWORD || process.env.BSKY_APP_PASSWORD)
  const posts = await fetchPublicPosts(bookmarks)
  const actions = planImport(bookmarks, posts, new Date().toISOString(), await existingLinks(directory))
  if (values.apply) await applyImport(directory, actions)

  const counts = {
    fetched: bookmarks.length,
    new: actions.filter((item) => item.action === 'new').length,
    duplicate: actions.filter((item) => item.action === 'duplicate').length,
    unavailable: actions.filter((item) => item.action === 'unavailable').length,
    fallbackDated: actions.filter((item) => {
      const source = item.link?.dateSource ?? item.dateSource
      return source && source !== 'saved'
    }).length,
  }
  const report = { collection: 'Saved Posts', mode: values.apply ? 'apply' : 'dry-run', counts, actions }
  const reportFile = values.apply ? '.context/bluesky-links-applied.json' : '.context/bluesky-links-preview.json'
  await mkdir('.context', { recursive: true })
  await writeTemporaryFile(reportFile, `${JSON.stringify(report, null, 2)}\n`, rename)
  console.log(`Bluesky Saved Posts ${report.mode}: ${JSON.stringify(counts)}. Report: ${reportFile}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
