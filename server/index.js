import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import { runAgent } from './agent.js'
import { openStore } from './store.js'

const store = openStore(process.env.DATABASE_PATH || 'support.sqlite')
const dist = resolve('dist')
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const active = new Set()
const limits = new Map()
const mime = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css'}
setInterval(() => {
  for (const [key,value] of limits) if (value.until < Date.now()) limits.delete(key)
}, 60000).unref()

function allowed(key, max) {
  let limit = limits.get(key)
  if (!limit || limit.until <= Date.now()) {
    limit = {until:Date.now()+60000, count:0}
    limits.set(key,limit)
  }
  return ++limit.count <= max
}

function json(res, status, body) {
  res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'})
  res.end(JSON.stringify(body))
}

async function message(req,res) {
  if (!req.headers['content-type']?.startsWith('application/json') || req.headers['sec-fetch-site'] === 'cross-site') {
    return json(res,415,{error:'Expected same-site JSON'})
  }
  const cookie = req.headers.cookie?.match(/(?:^|; )relay_session=([^;]+)/)?.[1]
  const session = idPattern.test(cookie || '') ? cookie : randomUUID()
  if (!allowed('ip:' + req.socket.remoteAddress, 160) || !allowed('session:' + session, 25)) {
    res.setHeader('Retry-After','60')
    return json(res,429,{error:'Too many requests. Try again in a minute.'})
  }
  if (active.has(session)) return json(res,409,{error:'A turn is already running. Try again shortly.'})
  let body
  try {
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 8192) {
        req.resume()
        return json(res,413,{error:'Request too large'})
      }
    }
    body = JSON.parse(raw)
  } catch {
    return json(res,400,{error:'Invalid request'})
  }
  const {id, accountId, text, fault} = body ?? {}
  if (typeof id !== 'string' || !idPattern.test(id) || typeof text !== 'string' || !text.trim() ||
      text.length > 1500 || typeof accountId !== 'string' || accountId.length > 40) {
    return json(res,400,{error:'Invalid turn'})
  }
  if (active.has(session)) return json(res,409,{error:'A turn is already running. Try again shortly.'})
  active.add(session)
  const abort = new AbortController()
  const emit = (event,payload) => {
    if (!res.destroyed) res.write('event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n')
  }
  res.on('close',() => abort.abort())
  res.writeHead(200, {
    'Content-Type':'text/event-stream',
    'Cache-Control':'no-cache, no-transform',
    'X-Accel-Buffering':'no',
    'Set-Cookie':'relay_session=' + session + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400' +
      (process.env.NODE_ENV === 'production' ? '; Secure' : '')
  })
  res.flushHeaders()
  try {
    await runAgent({store,session:session + ':' + accountId,id,accountId,input:text.trim(),fault,emit,signal:abort.signal})
  } catch {
    emit('error', {message:'The connection was interrupted. Retry this turn to recover its result.'})
  } finally {
    active.delete(session)
    res.end()
  }
}

createServer(async (req,res) => {
  try {
    const path = new URL(req.url,'http://localhost').pathname
    if (req.method === 'POST' && path === '/api/message') return await message(req,res)
    if (req.method === 'GET' && path === '/api/health') return json(res,200,{status:'ok'})
    if (req.method !== 'GET' || (path !== '/' && !path.startsWith('/assets/'))) return json(res,404,{error:'Not found'})
    const file = resolve(dist, '.' + (path === '/' ? '/index.html' : path))
    if (!file.startsWith(dist + sep)) return json(res,404,{error:'Not found'})
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) return json(res,404,{error:'Build the client with npm run build'})
    res.writeHead(200, {'Content-Type':mime[extname(file)] || 'application/octet-stream','Content-Length':info.size})
    createReadStream(file).on('error',() => res.destroy()).pipe(res)
  } catch {
    if (!res.headersSent) json(res,500,{error:'Support service is temporarily unavailable'})
    else res.end()
  }
}).listen(Number(process.env.PORT || 3000))
