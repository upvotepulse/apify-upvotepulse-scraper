# Reddit Public Data Scraper — Posts, Comments & Search

Read-only Apify Actor powered by [UpvotePulse](https://upvotepulse.com) returning clean, normalized JSON from public Reddit pages.

- **Subreddit posts** (`subreddit_posts`): Fetch `hot`, `new`, `top`, or `rising` listings (1–100 items per page, cursor pagination).
- **Single post detail** (`post`): Fetch one public post by base36 ID, `t3_*` fullname, or public permalink URL.
- **Nested comment trees** (`post_comments`): Extract flattened comment trees with `parent_id` and `depth` (up to 100 comments, depth 1–8).
- **Keyword search** (`search`): Search globally or inside one subreddit (up to 25 posts per page, cursor pagination).
- **User profile overview** (`user_overview`): Public karma, creation timestamp, and verification state.
- **User activity** (`user_posts`): Recent public submissions, comments, or overview items (1–100 items per page).

## Pricing (Pay-Per-Event)

| Event | Price | Description |
| --- | --- | --- |
| `apify-actor-start` | `$0.001` | Flat startup fee per run covering container initialization. |
| `reddit-page-fetched` | `$0.005` | Per successful HTTP 200 page returning at least 1 item across posts, post detail, search, or user endpoints. |
| `reddit-comments-fetched` | `$0.006` | Per successful HTTP 200 comment tree request returning at least 1 comment. |

`apify-default-dataset-item` is disabled. Empty responses and HTTP 404/4xx/5xx responses incur zero item-event charges.

## Configuration

Store your UpvotePulse API key as the encrypted environment secret `UPVOTEPULSE_API_KEY` inside the Actor settings in Apify Console.

## Non-Affiliation Notice

UpvotePulse is an independent read-only data service unaffiliated with Reddit, Inc. All outputs reflect public read-only Reddit data with zero posting, voting, or moderation capabilities.
