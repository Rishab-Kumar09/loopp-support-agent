import { DatabaseSync } from 'node:sqlite'
import { policies } from './policies.js'

const stop = new Set('a an the to for is my i of can in and how on me about what do please it issue process request make give want need would like'.split(' '))
function vector(text) {
  const values = {}
  for (const token of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (!stop.has(token)) values[token] = 1
  }
  return values
}

function cosine(left, right) {
  const terms = Object.keys(left)
  return terms.filter(term => Object.hasOwn(right, term)).length /
    (Math.sqrt(terms.length * Object.keys(right).length) || 1)
}

export function openStore(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS chunks (
      id TEXT PRIMARY KEY, tier TEXT, data TEXT, vector TEXT
    );
    CREATE TABLE IF NOT EXISTS turns (
      session TEXT, id TEXT, input TEXT, response TEXT, intent TEXT,
      PRIMARY KEY(session,id)
    );
    CREATE TABLE IF NOT EXISTS refunds (
      session TEXT, account TEXT, turn TEXT, cents INTEGER,
      PRIMARY KEY(session,account)
    );
    CREATE TABLE IF NOT EXISTS tickets (
      session TEXT, turn TEXT, reason TEXT, reference TEXT,
      PRIMARY KEY(session,turn)
    );
  `)
  const seed = db.prepare('INSERT OR REPLACE INTO chunks VALUES (?,?,?,?)')
  for (const policy of policies) {
    seed.run(policy.id, policy.tier, JSON.stringify(policy), JSON.stringify(vector(policy.terms)))
  }
  return {
    retrieve(query, tier) {
      return db.prepare("SELECT data, vector FROM chunks WHERE tier IN (?, 'all')").all(tier)
        .map(row => ({...JSON.parse(row.data), score:cosine(vector(query), JSON.parse(row.vector))}))
        .sort((a,b) => b.score - a.score)
    },
    history(session) {
      return db.prepare('SELECT input, response, intent FROM turns WHERE session=? ORDER BY rowid DESC LIMIT 6').all(session).reverse()
    },
    prior(session, id) {
      return db.prepare('SELECT input,response FROM turns WHERE session=? AND id=?').get(session,id)
    },
    save(session, id, input, response, intent) {
      db.prepare('INSERT INTO turns VALUES (?,?,?,?,?)').run(session,id,input,response,intent)
    },
    refund(session, account, turn, cents) {
      db.prepare('INSERT OR IGNORE INTO refunds VALUES (?,?,?,?)').run(session,account,turn,cents)
      return db.prepare('SELECT turn,cents FROM refunds WHERE session=? AND account=?').get(session,account)
    },
    findRefund(session, account) {
      return db.prepare('SELECT turn,cents FROM refunds WHERE session=? AND account=?').get(session,account)
    },
    escalate(session, turn, reason) {
      const reference = 'SUP-' + turn.slice(0,8).toUpperCase()
      db.prepare('INSERT OR IGNORE INTO tickets VALUES (?,?,?,?)').run(session,turn,reason,reference)
      return reference
    },
    close: () => db.close()
  }
}
