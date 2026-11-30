export function blobStore(blobs, retrieve) {
  const read = key => blobs.get(key, {type:'json'})
  async function writeOnce(key, data) {
    const {modified} = await blobs.setJSON(key,data,{onlyIfNew:true})
    return modified ? data : await read(key)
  }
  const historyKey = session => 'history/' + session
  return {
    retrieve,
    async history(session) {
      const turns = await read(historyKey(session))
      return (turns ?? []).slice(-6)
    },
    async prior(session,id) {
      return (await read(historyKey(session)))?.find(turn => turn.id === id)
    },
    async save(session,id,input,response,intent) {
      const key = historyKey(session)
      const turn = {id,input,response,intent}
      for (let attempt = 0; attempt < 5; attempt++) {
        const record = await blobs.getWithMetadata(key,{type:'json'})
        const history = record?.data ?? []
        const existing = history.find(item => item.id === id)
        if (existing) {
          if (existing.input !== input) throw new Error('Turn ID already used')
          return existing
        }
        const condition = record ? {onlyIfMatch:record.etag} : {onlyIfNew:true}
        const result = await blobs.setJSON(key,[...history.slice(-63),turn],condition)
        if (result.modified) return turn
      }
      throw new Error('Session history changed concurrently')
    },
    refund: (session,account,turn,cents) => writeOnce('refunds/' + session + '/' + account,{turn,cents}),
    findRefund: (session,account) => read('refunds/' + session + '/' + account),
    async escalate(session,turn,reason) {
      const ticket = await writeOnce('tickets/' + session + '/' + turn,{
        reason,reference:'SUP-' + turn.slice(0,8).toUpperCase()
      })
      return ticket.reference
    }
  }
}
