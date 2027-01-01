// 共同飼主同步 POST /api/share
// 一個「家庭」是一份文件 { owners, pets }；家庭 id 是 32 位亂碼，只有成員的手機知道，等於鑰匙
// 給人輸入的 6 碼有兩種：共用碼（24 小時有效，用來加入家庭）、寵物 ID（用來匯入單一寵物的副本）
import { randomInt } from 'node:crypto'
import { accessOk, readBody } from './consultApi.js'
import { openStore } from './shareStore.js'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // 去掉容易看錯的 I O 0 1
const INVITE_TTL = 24 * 60 * 60
const MAX_DOC = 900_000
const MAX_PETS = 30
const MAX_MISSES = 20 // 同一個來源 10 分鐘內最多輸錯幾次，避免有人亂猜

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const HID = /^[a-f0-9]{32}$/
const CODE = /^[A-HJ-NP-Z2-9]{6}$/
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')

class ShareError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const homeKey = (id) => {
  if (typeof id !== 'string' || !HID.test(id)) throw new ShareError(400, '請求格式錯誤')
  return `home:${id}`
}

async function findPet(db, code) {
  const ref = JSON.parse((await db.get(`pet:${code}`)) || 'null')
  if (!ref) return null
  const { doc } = await db.getDoc(`home:${ref.home}`)
  const pet = doc?.pets?.[ref.id]
  return pet?.info?.code === code ? { home: ref.home, pet } : null
}

const actions = {
  // 讀取家庭資料；版本沒變就不重傳
  async pull(db, b) {
    const { rev, doc } = await db.getDoc(homeKey(b.id))
    return doc && rev === b.rev ? { rev, same: true } : { rev, doc }
  },

  // 存回家庭資料；from 是合併前自己的舊家庭，寵物 ID 會一起搬過來
  async push(db, b) {
    const key = homeKey(b.id)
    if (b.from) homeKey(b.from)
    const pets = b.doc?.pets
    if (!isObj(pets) || !isObj(b.doc.owners) || !Number.isInteger(b.rev)) throw new ShareError(400, '請求格式錯誤')
    if (Object.keys(pets).length > MAX_PETS) throw new ShareError(400, `最多只能有 ${MAX_PETS} 隻寵物`)
    if (JSON.stringify(b.doc).length > MAX_DOC) throw new ShareError(413, '資料太多，沒辦法同步')
    const list = Object.entries(pets).map(([id, p]) => ({ id, code: p?.info?.code }))
    if (list.some((p) => !CODE.test(p.code))) throw new ShareError(400, '寵物 ID 格式錯誤')

    // 寵物 ID 已經被別的家庭用掉 → 請前端換一個
    const found = await Promise.all(list.map((p) => findPet(db, p.code)))
    const taken = list.filter((_, i) => found[i] && found[i].home !== b.id && found[i].home !== b.from).map((p) => p.id)
    if (taken.length) return { taken }

    if (!(await db.casDoc(key, b.rev, { owners: b.doc.owners, pets }))) return { conflict: true }
    await Promise.all(list.map((p, i) => found[i]?.home !== b.id && db.set(`pet:${p.code}`, JSON.stringify({ home: b.id, id: p.id }))))
    if (b.from && b.from !== b.id) await db.del(`home:${b.from}`)
    return { rev: b.rev + 1 }
  },

  // 產生共用碼；還沒過期就沿用同一個
  async invite(db, b) {
    const { doc } = await db.getDoc(homeKey(b.id))
    if (!doc) throw new ShareError(404, '還沒有可以共享的資料，請再試一次')
    const old = JSON.parse((await db.get(`invite-of:${b.id}`)) || 'null')
    if (old && old.expires > Date.now() + 60_000) return old
    let code = newCode()
    while (await db.get(`invite:${code}`)) code = newCode()
    const invite = { code, expires: Date.now() + INVITE_TTL * 1000 }
    await db.set(`invite:${code}`, b.id, INVITE_TTL)
    await db.set(`invite-of:${b.id}`, JSON.stringify(invite), INVITE_TTL)
    return invite
  },

  // 用共用碼查家庭（前端先給使用者確認，再合併）
  async join(db, b) {
    const id = CODE.test(b.code) ? await db.get(`invite:${b.code}`) : null
    const { rev, doc } = id ? await db.getDoc(`home:${id}`) : {}
    if (!doc) throw new ShareError(404, '找不到這個共用碼，可能輸入錯誤或已經過期')
    return { id, rev, doc }
  },

  // 用寵物 ID 取得單一寵物的資料
  async pet(db, b) {
    const hit = CODE.test(b.code) ? await findPet(db, b.code) : null
    if (!hit) throw new ShareError(404, '找不到這個寵物 ID，請確認有沒有輸入錯誤')
    return { pet: hit.pet }
  },

  // 停止共享：把自己從家庭移除；沒有人了就刪掉
  async leave(db, b) {
    const key = homeKey(b.id)
    for (let i = 0; i < 5; i++) {
      const { rev, doc } = await db.getDoc(key)
      if (!doc) return { ok: true }
      const owners = { ...doc.owners }
      delete owners[b.me]
      if (!Object.keys(owners).length) {
        await db.del(key)
        return { ok: true }
      }
      if (await db.casDoc(key, rev, { ...doc, owners })) return { ok: true }
    }
    throw new ShareError(409, '對方正在更新資料，請再試一次')
  },
}

export async function handleShare(req, res, env = {}, getBody = () => readBody(req)) {
  const json = (status, obj) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(obj))
  }
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  if (!accessOk(req, env.CONSULT_ACCESS_CODE)) return json(401, { error: '需要通行碼', needCode: true })

  try {
    let body
    try {
      const raw = await getBody()
      body = typeof raw === 'string' ? JSON.parse(raw) : raw
    } catch {
      throw new ShareError(400, '請求格式錯誤')
    }
    if (!isObj(body) || !Object.hasOwn(actions, body.action)) throw new ShareError(400, '請求格式錯誤')
    const db = openStore(env)
    if (!db) throw new ShareError(503, '雲端版還沒有設定同步用的資料庫')

    const guess = body.action === 'join' || body.action === 'pet'
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '').split(',')[0].trim()
    if (guess && Number(await db.get(`miss:${ip}`)) >= MAX_MISSES) throw new ShareError(429, '輸入錯誤太多次，請 10 分鐘後再試')
    try {
      return json(200, await actions[body.action](db, body))
    } catch (err) {
      if (guess && err.status === 404) await db.incr(`miss:${ip}`, 600)
      throw err
    }
  } catch (err) {
    if (err instanceof ShareError) return json(err.status, { error: err.message })
    console.error('[share]', err?.message)
    return json(500, { error: '同步服務暫時有問題，請稍後再試' })
  }
}
