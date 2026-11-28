import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { runAgent } from '../server/agent.js'
import { openStore } from '../server/store.js'

function fixture(t) {
  const store = openStore(':memory:')
  t.after(() => store.close())
  return async (input, options = {}) => {
    const events = []
    await runAgent({store,session:'test',id:randomUUID(),accountId:'pro-demo',input,
      signal:new AbortController().signal,emit:(kind,data) => events.push({kind,...data}),...options})
    return {events,text:events.filter(event => event.kind === 'delta').map(event => event.text).join('')}
  }
}

test('Pro refund is grounded, streamed, and replayable across modes', async t => {
  const run = fixture(t)
  assert.match((await run('What is my refund limit?')).text,/\$50/)
  const id = randomUUID()
  const reply = await run('Issue a $20 refund',{id})
  assert.match(reply.text,/issued a simulated refund of \$20.00/)
  assert.ok(reply.events.some(event => event.name === 'Issue simulated refund' && event.status === 'complete'))
  assert.equal((await run('Issue a $20 refund',{id})).text,reply.text)
  assert.match((await run('Issue a $20 refund')).text,/already been refunded/)
})

test('Out-of-scope and ineligible actions create tickets', async t => {
  const run = fixture(t)
  assert.match((await run('What is the capital of France?')).text,/support ticket/)
  assert.match((await run('Issue a $20 refund',{accountId:'starter-demo'})).text,/human review/)
  assert.match((await run('Issue a $10 refund',{accountId:'expired-demo'})).text,/human review/)
})

test('Timeout falls back and billing errors escalate', async t => {
  const run = fixture(t)
  const fallback = await run('I need to reset my password',{fault:'timeout'})
  assert.match(fallback.text,/Forgot password/)
  assert.ok(fallback.events.some(event => event.kind === 'warning'))
  assert.match((await run('Issue a 20 dollar refund',{fault:'tool'})).text,/support ticket/)
  assert.match((await run('Issue a 20 dollar refund')).text,/\$20.00/)
})

test('An amount-only follow-up requires a pending refund request', async t => {
  const run = fixture(t)
  assert.doesNotMatch((await run('$20')).text,/issued/)
  assert.match((await run('Issue a refund')).text,/exact amount/)
  assert.match((await run('$20')).text,/issued a simulated refund/)
})
