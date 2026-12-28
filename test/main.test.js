import assert from 'node:assert/strict'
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

test('paginates with cursor, charges 1 event per non-empty HTTP 200 page, and stops on limit', async () => {
  const calls = []
  const charged = []
  const pushed = []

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
      charged.push(evt)
      return { eventChargeLimitReached: calls.length >= 2 }
    },
    pushData: async (items) => {
      pushed.push(...items)
    },
  })

  assert.equal(calls.length, 2)
  assert.match(calls[1], /after=cur_2/)
  assert.deepEqual(charged, [
    { eventName: 'reddit-page-fetched', count: 1 },
    { eventName: 'reddit-page-fetched', count: 1 },
  ])
  assert.equal(pushed.length, 3)
  assert.equal(summary.stoppedReason, 'charge_limit_reached')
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
