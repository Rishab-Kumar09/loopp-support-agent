import assert from 'node:assert/strict'
import { test } from 'node:test'
import support from '../netlify/functions/support.mjs'
import { blobStore } from '../server/blob-store.js'

test('Netlify health and invalid message routes work without credentials', async () => {
  const health = await support(new Request('https://demo.example/api/health'))
  assert.deepEqual(await health.json(),{status:'ok'})
  const invalid = await support(new Request('https://demo.example/api/message',{
    method:'POST',headers:{'Content-Type':'application/json'},body:'{}'
  }))
  assert.equal(invalid.status,400)
})

test('Blob store preserves concurrent turns and issues one refund per account', async () => {
  const values = new Map()
  const store = blobStore({
    async get(key) { return values.get(key)?.data ?? null },
    async getWithMetadata(key) { return values.get(key) ?? null },
    async setJSON(key,data,{onlyIfNew,onlyIfMatch}) {
      const previous = values.get(key)
      if (onlyIfNew ? previous : previous?.etag !== onlyIfMatch) return {modified:false}
      values.set(key,{data,etag:String(Number(previous?.etag ?? 0)+1)})
      return {modified:true}
    }
  },() => [])
  await Promise.all([
    store.save('session','a','first','first reply','refund'),
    store.save('session','b','second','second reply','access')
  ])
  assert.deepEqual((await store.history('session')).map(turn => turn.id).sort(),['a','b'])
  assert.equal((await store.prior('session','a')).response,'first reply')
  const [first,second] = await Promise.all([
    store.refund('session','account','a',1000),store.refund('session','account','b',2000)
  ])
  assert.deepEqual(first,second)
})
