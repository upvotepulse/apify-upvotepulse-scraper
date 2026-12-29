import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { resolveRequestSpec, runScraper } from '../src/runner.js'

test('resolves all 6 read-only modes and enforces PPE event separation', () => {
  assert.equal(
    resolveRequestSpec({ mode: 'subreddit_posts', subreddit: 'r/saas', limit: 25 }).eventName,
    'reddit-page-fetched',
  )
  assert.equal(
    resolveRequestSpec({ mode: 'post', postId: '1h9abc2' }).eventName,
    'reddit-page-fetched',
  )
  assert.equal(
    resolveRequestSpec({ mode: 'post_comments', postId: '1h9abc2', limit: 100 }).eventName,
    'reddit-comments-fetched',
  )
  assert.equal(
    resolveRequestSpec({ mode: 'search', query: 'typescript', limit: 50 }).params.limit,
    25,
  )
  assert.equal(
    resolveRequestSpec({ mode: 'user_overview', username: 'u/reddit' }).params.username,
    'reddit',
  )
  assert.equal(
    resolveRequestSpec({ mode: 'user_posts', username: 'reddit', activityType: 'comments' })
      .params.type,
    'comments',
  )
})

test('applies mode-specific defaults and validates user_posts sort', () => {
  const schemaUrl = new URL('../.actor/input_schema.json', import.meta.url)
  const { properties } = JSON.parse(readFileSync(schemaUrl, 'utf8'))
  assert.equal(properties.sort.default, undefined)
  assert.equal(properties.time.default, undefined)

  const subreddit = resolveRequestSpec({ mode: 'subreddit_posts', subreddit: 'saas' })
  const comments = resolveRequestSpec({ mode: 'post_comments', postId: '1h9abc2' })
  const search = resolveRequestSpec({ mode: 'search', query: 'typescript' })
  const user = { mode: 'user_posts', username: 'reddit' }

  assert.equal(subreddit.params.sort, 'new')
  assert.equal(subreddit.params.time, 'day')
  assert.equal(comments.params.sort, 'top')
  assert.equal(search.params.sort, 'new')
  assert.equal(search.params.time, 'week')
  assert.equal(resolveRequestSpec(user).params.sort, 'new')
  assert.equal(resolveRequestSpec({ ...user, sort: ' ' }).params.sort, 'new')
  assert.equal(resolveRequestSpec({ ...user, sort: 'top' }).params.sort, 'top')
  for (const sort of ['hot', 1]) {
    assert.throws(() => resolveRequestSpec({ ...user, sort }), /user_posts.*new.*top/)
  }
})

test('paginates with cursor, charges 1 event per non-empty HTTP 200 page, and stops on limit', async () => {
  const calls = []
  const charged = []
  const pushed = []
  const order = []

  const responses = [
    {
      data: [{ id: 'p1' }, { id: 'p2' }],
      meta: { item_count: 2, next_cursor: 'cur_2' },
    },
    {
      data: [{ id: 'p3' }],
      meta: { item_count: 1, next_cursor: 'cur_3' },
    },
  ]

  const summary = await runScraper({
    input: { mode: 'subreddit_posts', subreddit: 'saas', maxPages: 3 },
    apiKey: 'up_test_key_placeholder_1234567890',
    fetchImpl: async (url) => {
      calls.push(String(url))
      const payload = responses[calls.length - 1]
      return new Response(JSON.stringify(payload), { status: 200 })
    },
    charge: async (evt) => {
      order.push('charge')
      charged.push(evt)
      return { eventChargeLimitReached: calls.length >= 2 }
    },
    pushData: async (items) => {
      await Promise.resolve()
      pushed.push(...items)
      order.push('pushed')
    },
  })

  assert.equal(calls.length, 2)
  assert.match(calls[1], /after=cur_2/)
  assert.deepEqual(charged, [
    { eventName: 'reddit-page-fetched', count: 1 },
    { eventName: 'reddit-page-fetched', count: 1 },
  ])
  assert.equal(pushed.length, 3)
  assert.deepEqual(order, ['pushed', 'charge', 'pushed', 'charge'])
  assert.equal(summary.pagesFetched, 2)
  assert.equal(summary.itemsPushed, 3)
  assert.equal(summary.eventsCharged, 2)
  assert.equal(summary.stoppedReason, 'charge_limit_reached')
})

test('charges zero events when the dataset write fails', async () => {
  let charges = 0
  const run = runScraper({
    input: { mode: 'post', postId: '1h9abc2' },
    apiKey: 'test',
    fetchImpl: async () => Response.json({ data: { id: '1h9abc2' } }),
    pushData: async () => {
      throw new Error('Dataset write failed')
    },
    charge: async () => {
      charges += 1
    },
  })
  await assert.rejects(run, /Dataset write failed/)
  assert.equal(charges, 0)
})

test('warns on a capped search and counts a saved page at the charge limit', async () => {
  const warnings = []
  const summary = await runScraper({
    input: { mode: 'search', query: 'typescript', limit: 50 },
    apiKey: 'test',
    log: { warn: (message) => warnings.push(message) },
    fetchImpl: async (url) => {
      assert.equal(url.searchParams.get('limit'), '25')
      return Response.json({ data: [{ id: 'p1' }] })
    },
    pushData: async () => {},
    charge: async () => ({ chargedCount: 0, eventChargeLimitReached: true }),
  })
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /search.*25/i)
  assert.equal(summary.pagesFetched, 1)
  assert.equal(summary.itemsPushed, 1)
  assert.equal(summary.eventsCharged, 0)
})

test('retries 429, 502 and 503 with bounded Retry-After delays and fresh abort signals', async () => {
  const cases = [
    [429, '2', 2000],
    [502, new Date(Date.now() + 60_000).toUTCString(), 30_000],
    [503, '0', 0],
  ]
  for (const [status, retryAfter, delay] of cases) {
    const signals = []
    const waits = []
    const summary = await runScraper({
      input: { mode: 'post', postId: '1h9abc2' },
      apiKey: 'test',
      fetchImpl: async (url, { signal }) => {
        assert.ok(signal instanceof AbortSignal)
        signals.push(signal)
        if (signals.length === 1) {
          return new Response(null, { status, headers: { 'Retry-After': retryAfter } })
        }
        return Response.json({ data: { id: '1h9abc2' } })
      },
      sleepImpl: async (ms) => waits.push(ms),
      pushData: async () => {},
      charge: async () => ({ chargedCount: 1 }),
    })
    assert.deepEqual(waits, [delay])
    assert.equal(signals.length, 2)
    assert.notEqual(signals[0], signals[1])
    assert.equal(summary.pagesFetched, 1)
    assert.equal(summary.eventsCharged, 1)
  }
})

test('backs off twice on persistent 503 and fails immediately on 400, 500 and 504', async () => {
  for (const status of [503, 400, 500, 504]) {
    let attempts = 0
    const waits = []
    const run = runScraper({
      input: { mode: 'post', postId: '1h9abc2' },
      apiKey: 'test',
      fetchImpl: async () => {
        attempts += 1
        return new Response(null, { status })
      },
      sleepImpl: async (ms) => waits.push(ms),
    })
    await assert.rejects(run, new RegExp('API error .*' + status))
    assert.equal(attempts, status === 503 ? 3 : 1)
    assert.deepEqual(waits, status === 503 ? [1000, 2000] : [])
  }
})

test('charges zero events on 404 or empty HTTP 200 responses', async () => {
  const charged = []

  const emptySummary = await runScraper({
    input: { mode: 'search', query: 'unlikely-query' },
    apiKey: 'up_test_key_placeholder_1234567890',
    fetchImpl: async () =>
      new Response(JSON.stringify({ data: [], meta: { item_count: 0, next_cursor: null } }), {
        status: 200,
      }),
    charge: async (evt) => {
      charged.push(evt)
      return { eventChargeLimitReached: false }
    },
    pushData: async () => {},
  })

  assert.equal(emptySummary.eventsCharged, 0)
  assert.equal(emptySummary.stoppedReason, 'empty_page')

  const notFoundSummary = await runScraper({
    input: { mode: 'post', postId: 'missing1' },
    apiKey: 'up_test_key_placeholder_1234567890',
    sleepImpl: async () => assert.fail('Unexpected retry on HTTP 404'),
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ error: { code: 'not_found', message: 'Post not found.' } }),
        { status: 404 },
      ),
    charge: async (evt) => {
      charged.push(evt)
      return { eventChargeLimitReached: false }
    },
    pushData: async () => {},
  })

  assert.equal(notFoundSummary.eventsCharged, 0)
  assert.equal(notFoundSummary.stoppedReason, 'not_found')
  assert.equal(charged.length, 0)
})
