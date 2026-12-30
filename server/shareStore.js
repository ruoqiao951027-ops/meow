// 同步資料的儲存處：有設定 Redis（Upstash REST）就用 Redis，本機開發沒設定時存在專案裡的 share-data.local
import { readFileSync, renameSync, writeFileSync } from 'node:fs'

const FILE = 'share-data.local'

// 版本相符才寫入：避免兩支手機同時存檔時互相蓋掉
const CAS = `local r = redis.call('HGET', KEYS[1], 'rev') or '0'
if r ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'rev', ARGV[2], 'doc', ARGV[3])
return 1`

function redisStore(url, token) {
  const cmd = async (...args) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok || j.error) throw new Error(`redis ${res.status} ${j.error ?? ''}`)
    return j.result
  }
  return {
    get: (key) => cmd('GET', key),
    set: (key, value, ttl) => (ttl ? cmd('SET', key, value, 'EX', ttl) : cmd('SET', key, value)),
    del: (key) => cmd('DEL', key),
    async incr(key, ttl) {
      const n = await cmd('INCR', key)
      if (n === 1) await cmd('EXPIRE', key, ttl)
      return n
    },
    async getDoc(key) {
      const [rev, doc] = await cmd('HMGET', key, 'rev', 'doc')
      return doc ? { rev: Number(rev), doc: JSON.parse(doc) } : { rev: 0, doc: null }
    },
    casDoc: async (key, rev, doc) => (await cmd('EVAL', CAS, 1, key, String(rev), String(rev + 1), JSON.stringify(doc))) === 1,
  }
}

// 本機版：同一個程序裡同步讀寫，不會有兩個請求交錯
let mem = null
function fileStore() {
  if (!mem) {
    try {
      mem = JSON.parse(readFileSync(FILE, 'utf8'))
    } catch (err) {
      if (err.code !== 'ENOENT') throw err // 檔案壞掉時不要當成空的蓋過去
      mem = {}
    }
  }
  const save = () => {
    writeFileSync(`${FILE}.tmp.local`, JSON.stringify(mem))
    renameSync(`${FILE}.tmp.local`, FILE)
  }
  const live = (key) => {
    const e = mem[key]
    if (e?.exp && e.exp < Date.now()) delete mem[key]
    return mem[key]
  }
  const put = (key, v, ttl) => {
    mem[key] = { v, ...(ttl && { exp: Date.now() + ttl * 1000 }) }
    save()
  }
  return {
    get: async (key) => live(key)?.v ?? null,
    set: async (key, value, ttl) => put(key, value, ttl),
    del: async (key) => {
      delete mem[key]
      save()
    },
    async incr(key, ttl) {
      const e = live(key)
      if (e) {
        e.v += 1
        save()
      } else put(key, 1, ttl)
      return mem[key].v
    },
    getDoc: async (key) => live(key)?.v ?? { rev: 0, doc: null },
    async casDoc(key, rev, doc) {
      if ((live(key)?.v.rev ?? 0) !== rev) return false
      put(key, { rev: rev + 1, doc })
      return true
    },
  }
}

export function openStore(env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN
  if (url && token) return redisStore(url, token)
  // Vercel 的硬碟不會保留檔案，沒接資料庫就不能同步
  return env.VERCEL ? null : fileStore()
}
