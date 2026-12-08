const postUriPattern = /^at:\/\/(did:[a-z0-9]+:[A-Za-z0-9._:%-]+)\/app\.bsky\.feed\.post\/([A-Za-z0-9._~:-]{1,512})$/

export function blueskyPostUriParts(uri: unknown): { did: string; rkey: string } | undefined {
  if (typeof uri !== 'string') return undefined
  const match = postUriPattern.exec(uri)
  if (!match || match[0] !== uri || match[2] === '.' || match[2] === '..') return undefined
  return { did: match[1], rkey: match[2] }
}
