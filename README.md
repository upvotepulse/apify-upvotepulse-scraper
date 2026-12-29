# Reddit Public Data Scraper — Posts, Comments & Search

Read-only Apify Actor powered by [UpvotePulse](https://upvotepulse.com/) returning clean, normalized JSON from public Reddit pages.

The Actor publisher configures `UPVOTEPULSE_API_KEY` as an encrypted secret in Apify Console. Buyers pay exclusively through Apify Pay-Per-Event and need no API key or separate UpvotePulse account.

## Extraction modes

The default page size is 25 items. Search caps each page at 25 posts.

| Mode | Public data | Default sort | Default time window |
| --- | --- | --- | --- |
| `subreddit_posts` | Subreddit listings with cursor pagination, 1–100 posts per page | `new` | `day` |
| `post` | One post by base36 ID, `t3_*` fullname, or permalink | — | — |
| `post_comments` | Up to 100 comments with `parent_id` and `depth`, up to 8 levels deep | `top` | — |
| `search` | Global or subreddit keyword results with cursor pagination, 1–25 posts per page | `new` | `week` |
| `user_overview` | Profile karma, creation time, and verification status | — | — |
| `user_posts` | Submissions, comments, or both, 1–100 items per page | `new` | — |

## Pricing (Pay-Per-Event)

| Event | Price | Description |
| --- | --- | --- |
| `apify-actor-start` | `$0.001` | Flat startup fee per run covering container initialization. |
| `reddit-page-fetched` | `$0.005` | Per successful HTTP 200 page returning at least 1 item across posts, post detail, search, or user endpoints. |
| `reddit-comments-fetched` | `$0.006` | Per successful HTTP 200 comment tree request returning at least 1 comment. |

The Actor charges a page or comment event after saving the records to the dataset. Empty responses, HTTP 4xx/5xx responses, and failed dataset writes incur zero page or comment event charges. `apify-default-dataset-item` is disabled.

## Non-Affiliation Notice

UpvotePulse is an independent read-only data service unaffiliated with Reddit, Inc. All outputs reflect public read-only Reddit data with zero posting, voting, or moderation capabilities.
