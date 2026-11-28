import React, { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useVoice } from './voice.js'
import './style.css'

const examples = ['What is my refund limit?', 'Issue a $20 refund', 'I need to reset my password']

async function streamTurn(turn, signal, onEvent) {
  const response = await fetch('/api/message', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(turn),signal
  })
  if (!response.ok) throw new Error((await response.json()).error)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    for (;;) {
      const {done,value} = await reader.read()
      if (done) return
      buffer += value
      let end
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const [event,data] = buffer.slice(0,end).split('\n')
        buffer = buffer.slice(end+2)
        onEvent(event.slice(7),JSON.parse(data.slice(6)))
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function App() {
  const [accountId,setAccount] = useState('pro-demo')
  const [fault,setFault] = useState('')
  const [draft,setDraft] = useState('')
  const [turns,setTurns] = useState([])
  const [busy,setBusy] = useState(false)
  const [drawer,setDrawer] = useState(false)
  const active = useRef(null)
  const panel = useRef(null)
  const voice = useVoice(value => send(value,'voice'), interrupt)
  const latest = turns.at(-1)

  function patch(id, update) {
    setTurns(items => items.map(item => item.id === id ? update(item) : item))
  }
  function interrupt() {
    active.current?.abort()
    active.current = null
    setBusy(false)
  }
  async function send(text, mode = 'chat', retry) {
    if (!text.trim() || active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    voice.silence()
    const turn = retry ?? {id:crypto.randomUUID(),accountId,text:text.trim(),fault}
    const row = {...turn,mode,reply:'',events:[],error:''}
    if (retry) patch(turn.id,() => row)
    else setTurns(items => [...items,row])
    setDraft('')
    let reply = ''
    let complete = false
    const requestedAt = performance.now()
    requestAnimationFrame(() => panel.current?.scrollTo(0,panel.current.scrollHeight))
    try {
      await streamTurn(turn,controller.signal,(kind,data) => {
        if (kind === 'delta') reply += data.text
        if (kind === 'done') {
          complete = true
          data.roundTripMs = Math.round(performance.now() - requestedAt)
        }
        if (kind === 'error') throw new Error(data.message)
        patch(turn.id,item => ({...item,reply,events:kind === 'delta' ? item.events : [...item.events,{kind,...data}]}))
        requestAnimationFrame(() => panel.current?.scrollTo(0,panel.current.scrollHeight))
      })
      if (!complete) throw new Error('The stream ended early. Retry to recover the result.')
      if (mode === 'voice' && active.current === controller) voice.speak(reply)
    } catch (error) {
      patch(turn.id,item => ({...item,error:controller.signal.aborted ? 'Turn interrupted.' : error.message}))
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy(false)
      }
    }
  }
  function switchAccount(event) {
    voice.stop()
    setAccount(event.target.value)
    setTurns([])
  }
  const events = latest?.events ?? []
  const timing = events.find(event => event.kind === 'done')
  const usage = events.filter(event => event.kind === 'usage').at(-1)
  return <main>
    <header>
      <div className="brand"><span className="logo" aria-hidden="true">R</span><div><strong>Relay</strong><small>Support desk</small></div></div>
      <div className="controls">
        <select aria-label="Demo account" value={accountId} onChange={switchAccount} disabled={busy}>
          <option value="pro-demo">Pro demo</option><option value="starter-demo">Starter demo</option><option value="expired-demo">Expired Pro demo</option>
        </select>
        <button aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>Observability</button>
      </div>
    </header>
    <div className="layout">
      <section className="workspace" aria-label="Support conversation">
        <div className="conversation" ref={panel}>
          {!turns.length && <div className="welcome"><p className="eyebrow">CUSTOMER SUPPORT</p><h1>How can we help?</h1>
            <p>Ask about billing, your subscription, or getting back into your account.</p>
            <div className="examples">{examples.map(text => <button key={text} onClick={() => send(text)}>{text} <span>↗</span></button>)}</div>
          </div>}
          {turns.map(turn => <article key={turn.id}>
            <p className="customer">{turn.text}</p>
            <div className="assistant">
              <strong>Relay</strong>
              <ul className="steps">{turn.events.filter(event => event.kind === 'step' && event.status === 'running').map(event => {
                const status = turn.events.findLast(item => item.kind === 'step' && item.name === event.name)?.status
                return <li key={event.name}><span className={status}>{status === 'complete' ? '✓' : status === 'failed' ? '!' : '•'}</span>{event.name}</li>
              })}</ul>
              {turn.reply && <p>{turn.reply}</p>}
              {turn.error && <p role="status">{turn.error} <button disabled={busy} onClick={() => send(turn.text,turn.mode,{id:turn.id,text:turn.text,accountId:turn.accountId,fault:turn.fault})}>Retry</button></p>}
            </div>
          </article>)}
        </div>
        <div className="composer">
          {voice.enabled && <div className="voice">
            <div className="wave" aria-hidden="true">{voice.bars.map((bar,i) => <i key={i} style={{height:bar}} />)}</div>
            <span>{voice.transcript || (voice.speaking ? 'Relay is speaking' : 'Listening…')}</span>
            <button onClick={() => {voice.silence();interrupt()}}>Interrupt</button>
          </div>}
          {voice.error && <p role="status" className="notice">{voice.error}</p>}
          <form onSubmit={event => {event.preventDefault();send(draft)}}>
            <input aria-label="Message" placeholder="Message Relay…" value={draft} onChange={event => setDraft(event.target.value)} maxLength={1500}/>
            <button type="button" aria-pressed={voice.enabled} onClick={() => voice.enabled ? voice.stop() : voice.start()}>{voice.enabled ? 'Voice on' : 'Voice'}</button>
            {busy ? <button type="button" onClick={interrupt}>Stop</button> : <button className="primary" disabled={!draft.trim()}>Send ↑</button>}
          </form>
          <small>Demo account · Actions are simulated</small>
        </div>
      </section>
      {drawer && <aside>
        <h2>Observability</h2>
        <label>Simulate failure <select value={fault} onChange={event => setFault(event.target.value)}>
          <option value="">None</option><option value="timeout">Model timeout</option><option value="rate">Model rate limit</option><option value="tool">Billing tool failure</option>
        </select></label>
        <dl><dt>Browser round trip</dt><dd>{timing ? timing.roundTripMs + ' ms' : '—'}</dd>
          <dt>Server response</dt><dd>{timing ? timing.latencyMs + ' ms' : '—'}</dd>
          <dt>First token</dt><dd>{timing ? timing.firstTokenMs + ' ms' : '—'}</dd>
          <dt>Tokens in / out</dt><dd>{usage ? usage.inputTokens + ' / ' + usage.outputTokens : '—'}</dd>
          <dt>Estimated cost</dt><dd>{usage?.cost != null ? '$' + usage.cost.toFixed(6) : '—'}</dd></dl>
        <h3>Latest turn trace</h3>
        {events.length ? events.filter(event => ['trace','step','warning'].includes(event.kind)).map((event,i) =>
          <pre key={i}>{JSON.stringify(event,null,2)}</pre>) : <p>Send a message to inspect its trace.</p>}
      </aside>}
    </div>
  </main>
}

createRoot(document.getElementById('root')).render(<App />)
