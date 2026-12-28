const DEFAULT_BASE_URL = 'https://upvotepulse.com'
const DEFAULT_MAX_PAGES = 1
const MAX_ALLOWED_PAGES = 10

const PAGINATED_MODES = new Set(['subreddit_posts', 'search', 'user_posts'])

export function resolveRequestSpec(input) {
  const mode = typeof input?.mode === 'string' ? input.mode.trim() : ''
  const rawLimit = Number.isFinite(Number(input?.limit))
    ? Math.floor(Number(input.limit))
    : 25
  const sort = typeof input?.sort === 'string' ? input.sort.trim() : ''
  const time = typeof input?.time === 'string' ? input.time.trim() : ''
  const maxPagesRaw = Number.isFinite(Number(input?.maxPages))
    ? Math.floor(Number(input.maxPages))
    : DEFAULT_MAX_PAGES
  const maxPages = PAGINATED_MODES.has(mode)
    ? Math.max(1, Math.min(MAX_ALLOWED_PAGES, maxPagesRaw))
    : 1

  switch (mode) {
    case 'subreddit_posts': {
      const subreddit = String(input?.subreddit ?? '').trim().replace(/^r\//i, '')
      if (!subreddit) {
        throw new Error('subreddit is required when mode is subreddit_posts.')
      }
      const params = {
        subreddit,
        sort: sort || 'new',
        time: time || 'day',
        limit: Math.max(1, Math.min(100, rawLimit)),
      }
      return {
        mode,
        path: '/v1/reddit/subreddit/posts',
        eventName: 'reddit-page-fetched',
        params,
        maxPages,
      }
    }
    case 'post': {
      const id = String(input?.postId ?? '').trim()
      const url = String(input?.postUrl ?? '').trim()
      if (!id && !url) {
        throw new Error('postId or postUrl is required when mode is post.')
      }
      const params = id ? { id } : { url }
      return {
        mode,
        path: '/v1/reddit/post',
        eventName: 'reddit-page-fetched',
        params,
        maxPages: 1,
      }
    }
    case 'post_comments': {
      const id = String(input?.postId ?? '').trim()
      if (!id) {
        throw new Error('postId is required when mode is post_comments.')
      }
      const depthRaw = Number.isFinite(Number(input?.depth))
        ? Math.floor(Number(input.depth))
        : 4
      const params = {
        id,
        sort: sort || 'top',
        depth: Math.max(1, Math.min(8, depthRaw)),
        limit: Math.max(1, Math.min(100, rawLimit)),
      }
      return {
        mode,
        path: '/v1/reddit/post/comments',
        eventName: 'reddit-comments-fetched',
        params,
        maxPages: 1,
      }
    }
    case 'search': {
      const q = String(input?.query ?? '').trim()
      if (!q) {
        throw new Error('query is required when mode is search.')
      }
      const subreddit = String(input?.subreddit ?? '').trim().replace(/^r\//i, '')
      const params = {
        q,
        ...(subreddit ? { subreddit } : {}),
        sort: sort || 'new',
        time: time || 'week',
        limit: Math.max(1, Math.min(25, rawLimit)),
      }
      return {
        mode,
        path: '/v1/reddit/search',
        eventName: 'reddit-page-fetched',
        params,
        maxPages,
      }
    }
    case 'user_overview': {
      const username = String(input?.username ?? '').trim().replace(/^u\//i, '')
      if (!username) {
        throw new Error('username is required when mode is user_overview.')
      }
      return {
        mode,
        path: '/v1/reddit/user/overview',
        eventName: 'reddit-page-fetched',
        params: { username },
        maxPages: 1,
      }
    }
    case 'user_posts': {
      const username = String(input?.username ?? '').trim().replace(/^u\//i, '')
      if (!username) {
        throw new Error('username is required when mode is user_posts.')
      }
      const activityType = String(input?.activityType ?? 'submitted').trim()
      const params = {
        username,
        type: ['submitted', 'comments', 'overview'].includes(activityType)
          ? activityType
          : 'submitted',
        sort: sort === 'top' ? 'top' : 'new',
        limit: Math.max(1, Math.min(100, rawLimit)),
      }
      return {
        mode,
        path: '/v1/reddit/user/posts',
        eventName: 'reddit-page-fetched',
        params,
        maxPages,
      }
    }
    default:
      throw new Error(
        `Unsupported mode "${mode}". Choose subreddit_posts, post, post_comments, search, user_overview, or user_posts.`,
      )
  }
}

export function buildRequestUrl(baseUrl, path, params, cursor) {
  const url = new URL(path, baseUrl)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      url.searchParams.set(key, String(value))
    }
  }
  if (cursor) {
    url.searchParams.set('after', cursor)
  }
  return url
}

export async function runScraper({
  input,
  apiKey,
  baseUrl = DEFAULT_BASE_URL,
  fetchImpl = globalThis.fetch,
  charge,
  pushData,
  log = console,
}) {
  const trimmedKey = String(apiKey ?? '').trim()
  if (!trimmedKey) {
    throw new Error('UPVOTEPULSE_API_KEY secret is required.')
  }

  const spec = resolveRequestSpec(input)
  let cursor = null
  let pagesFetched = 0
  let itemsPushed = 0
  let eventsCharged = 0
  let stoppedReason = 'completed'

  for (let page = 1; page <= spec.maxPages; page += 1) {
    const url = buildRequestUrl(baseUrl, spec.path, spec.params, cursor)
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        Accept: 'application/json',
      },
    })

    const body = await response.json().catch(() => null)
    if (!response.ok) {
      const code = body?.error?.code ?? `http_${response.status}`
      const msg = body?.error?.message ?? `Request failed with status ${response.status}.`
      if (response.status === 404) {
        log.warn?.(`Resource unavailable (${code}): ${msg}`)
        stoppedReason = 'not_found'
        break
      }
      throw new Error(`UpvotePulse API error (${response.status} ${code}): ${msg}`)
    }

    const rawData = body?.data
    const records = Array.isArray(rawData)
      ? rawData
      : rawData && typeof rawData === 'object'
        ? [rawData]
        : []
    const itemCount =
      Number.isFinite(Number(body?.meta?.item_count)) && Number(body.meta.item_count) >= 0
        ? Math.floor(Number(body.meta.item_count))
        : records.length

    if (records.length === 0 || itemCount === 0) {
      stoppedReason = 'empty_page'
      break
    }

    const chargeResult = await charge({ eventName: spec.eventName, count: 1 })
    eventsCharged += 1
    pagesFetched += 1

    await pushData(records)
    itemsPushed += records.length

    if (chargeResult?.eventChargeLimitReached) {
      stoppedReason = 'charge_limit_reached'
      break
    }

    const nextCursor =
      typeof body?.meta?.next_cursor === 'string' && body.meta.next_cursor.trim()
        ? body.meta.next_cursor.trim()
        : null
    if (!nextCursor || page >= spec.maxPages) {
      break
    }
    cursor = nextCursor
  }

  return {
    mode: spec.mode,
    eventName: spec.eventName,
    pagesFetched,
    itemsPushed,
    eventsCharged,
    stoppedReason,
  }
}
