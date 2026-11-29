import { randomUUID } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { openStore } from '../../server/store.js'
import { blobStore } from '../../server/blob-store.js'
import { runAgent } from '../../server/agent.js'

const {retrieve} = openStore(':memory:')
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const json = (status,body) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}})

export const config = {
  path:['/api/message','/api/health'],
  rateLimit:{action:'rate_limit',windowLimit:60,windowSize:60,aggregateBy:['ip','domain']}
}

export default async function support(req) {
  if (new URL(req.url).pathname === '/api/health' && req.method === 'GET') {
    return json(200,{status:'ok'})
  }
  if (req.method !== 'POST') return json(405,{error:'Method not allowed'})
  if (!req.headers.get('content-type')?.startsWith('application/json') || req.headers.get('sec-fetch-site') === 'cross-site') {
    return json(415,{error:'Expected same-site JSON'})
  }
  let body
  try {
    const raw = await req.text()
    if (raw.length > 8192) return json(413,{error:'Request too large'})
    body = JSON.parse(raw)
  } catch {
    return json(400,{error:'Invalid request'})
  }
  const {id,accountId,text,fault} = body ?? {}
  if (typeof id !== 'string' || !uuid.test(id) || typeof text !== 'string' ||
      !text.trim() || text.length > 1500 || typeof accountId !== 'string' ||
      !/^[a-z0-9-]{1,40}$/.test(accountId)) {
    return json(400,{error:'Invalid turn'})
  }
  const cookie = req.headers.get('cookie')?.match(/(?:^|; )relay_session=([^;]+)/)?.[1]
  const session = uuid.test(cookie ?? '') ? cookie : randomUUID()
  const abort = new AbortController()
  const signal = AbortSignal.any([abort.signal,req.signal])
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event,data) => {
        if (!signal.aborted) controller.enqueue(encoder.encode('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'))
      }
      emit('connected',{})
      try {
        const store = blobStore(getStore({name:'relay-support',consistency:'strong'}),retrieve)
        await runAgent({store,session:session + ':' + accountId,id,accountId,input:text.trim(),fault,emit,signal})
      } catch {
        emit('error',{message:'The support service could not finish this turn. Please retry.'})
      } finally {
        if (!abort.signal.aborted) controller.close()
      }
    },
    cancel() {
      abort.abort()
    }
  })
  return new Response(stream,{headers:{
    'Content-Type':'text/event-stream',
    'Cache-Control':'no-cache, no-transform',
    'Set-Cookie':'relay_session=' + session + '; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=86400'
  }})
}
