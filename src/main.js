import { Actor } from 'apify'

import { runScraper } from './runner.js'

await Actor.init()

try {
  const input = (await Actor.getInput()) ?? {}
  const apiKey = process.env.UPVOTEPULSE_API_KEY ?? ''
  const baseUrl = process.env.UPVOTEPULSE_BASE_URL || 'https://upvotepulse.com'

  const summary = await runScraper({
    input,
    apiKey,
    baseUrl,
    charge: ({ eventName, count }) => Actor.charge({ eventName, count }),
    pushData: (items) => Actor.pushData(items),
    log: console,
  })

  await Actor.setValue('SUMMARY', summary)
  console.log('Run completed:', JSON.stringify(summary))
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  console.error('Run failed:', message)
  await Actor.fail(message)
} finally {
  await Actor.exit()
}
