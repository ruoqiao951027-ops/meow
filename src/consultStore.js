// 諮詢對話的資料與 AI 連線，放在頁面元件之外：
// 切到其他分頁時諮詢頁會被關掉，但這裡的回答會繼續接收，回到諮詢頁就看得到結果
import { useSyncExternalStore } from 'react'

const storeKey = (petId) => `meow-consult-${petId}`
let nextId = Date.now()
export const uid = () => String(nextId++)

const chats = new Map() // petId → { messages, busy }
const ctrls = new Map() // petId → AbortController
const unread = new Set() // 在別的分頁時回答完成的寵物
let viewing = null // 現在畫面上開著哪隻寵物的諮詢頁
const listeners = new Set()

function emit() {
  listeners.forEach((fn) => fn())
}
function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function load(petId) {
  try {
    return JSON.parse(localStorage.getItem(storeKey(petId))) ?? []
  } catch {
    return []
  }
}

// 存檔：照片太大不存，只留張數；回答中途不存，回答完再存
function persist(petId, messages) {
  try {
    const slim = messages
      .filter((m) => !m.pending)
      .map(({ images: imgs, ...m }) => (imgs?.length ? { ...m, imageCount: imgs.length } : m))
    localStorage.setItem(storeKey(petId), JSON.stringify(slim.slice(-60)))
  } catch {
    /* 存不下就算了 */
  }
}

export function getChat(petId) {
  if (!chats.has(petId)) chats.set(petId, { messages: load(petId), busy: false })
  return chats.get(petId)
}

function setChat(petId, patch) {
  const next = { ...getChat(petId), ...patch }
  chats.set(petId, next)
  if (!next.busy) persist(petId, next.messages)
  emit()
}

const updateMessage = (petId, id, fn) =>
  setChat(petId, { messages: getChat(petId).messages.map((m) => (m.id === id ? fn(m) : m)) })

export const useChat = (petId) => useSyncExternalStore(subscribe, () => getChat(petId))

// ---------- 未讀提示（諮詢書籤上的小紅點） ----------
export const hasUnread = () => unread.size > 0
export const useHasUnread = () => useSyncExternalStore(subscribe, hasUnread)
export function setViewing(petId) {
  viewing = petId
  if (petId && unread.delete(petId)) emit()
}

// ---------- 通行碼（雲端版）：第一次用時輸入一次，之後記在這支手機上 ----------
const CODE_KEY = 'meow-access-code'
const readCode = () => {
  try {
    return localStorage.getItem(CODE_KEY) || ''
  } catch {
    return ''
  }
}
const saveCode = (c) => {
  try {
    if (c) localStorage.setItem(CODE_KEY, c)
    else localStorage.removeItem(CODE_KEY)
  } catch {
    /* 存不了就每次輸入 */
  }
}

// ---------- 對 /api/consult 送出並逐字接收 ----------
async function streamConsult({ messages, petContext, signal, onText }) {
  const post = (code) =>
    fetch('/api/consult', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(code && { 'X-Access-Code': code }) },
      body: JSON.stringify({ messages, petContext }),
      signal,
    })
  let res = await post(readCode())
  if (res.status === 401) {
    const code = window.prompt(readCode() ? '通行碼不正確，請重新輸入：' : '請輸入通行碼（只要輸入一次）：')?.trim()
    if (!code) throw new Error('需要通行碼才能使用 AI 功能。')
    res = await post(code)
    saveCode(res.status === 401 ? '' : code)
    if (res.status === 401) throw new Error('通行碼不正確，下次送出時可以再輸入一次。')
  }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}))
    if (res.status === 404) throw new Error('找不到 AI 服務，請用 npm run dev 啟動 App。')
    throw new Error(j.error || `連線失敗（${res.status}）`)
  }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let error = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      if (!line.trim()) continue
      const ev = JSON.parse(line)
      if (ev.t === 'text') onText(ev.v)
      else if (ev.t === 'error') error = ev.v
    }
  }
  if (error) throw new Error(error)
}

const toApiImage = (dataUrl) => ({ media_type: 'image/jpeg', data: dataUrl.split(',')[1] })

// hidden：送給 AI 但不顯示在對話裡的補充資料；meta：掛在 AI 回答上的額外資料（例如健康週報卡片）
export async function sendMessage(petId, { text, images = [], hidden = '', meta = {}, petContext }) {
  const chat = getChat(petId)
  const t = text.trim()
  if ((!t && images.length === 0) || chat.busy) return
  const userMsg = { id: uid(), role: 'user', text: t, images, ...(hidden && { hidden }) }
  const aid = uid()
  const history = [...chat.messages, userMsg]
  setChat(petId, { messages: [...history, { id: aid, role: 'assistant', text: '', pending: true, ...meta }], busy: true })

  const ctrl = new AbortController()
  ctrls.set(petId, ctrl)
  const payload = history
    .filter((m) => !m.error && (m.text || m.images?.length))
    .map((m) => ({
      role: m.role,
      text: m.hidden ? `${m.text}\n\n${m.hidden}` : m.text,
      images: (m.images || []).map(toApiImage),
    }))

  let finalPatch
  try {
    await streamConsult({
      messages: payload,
      petContext,
      signal: ctrl.signal,
      onText: (v) => updateMessage(petId, aid, (m) => ({ ...m, text: m.text + v })),
    })
    finalPatch = (m) => ({ ...m, pending: false })
  } catch (err) {
    finalPatch =
      err.name === 'AbortError'
        ? (m) => ({ ...m, pending: false, text: m.text || '（已停止）', stopped: true })
        : (m) => ({ ...m, pending: false, error: true, text: err.message || '發生錯誤，請再試一次。' })
  } finally {
    ctrls.delete(petId)
  }
  // 回答完成時不在這隻寵物的諮詢頁 → 書籤亮小紅點
  if (viewing !== petId) unread.add(petId)
  setChat(petId, { messages: getChat(petId).messages.map((m) => (m.id === aid ? finalPatch(m) : m)), busy: false })
}

export const stopReply = (petId) => ctrls.get(petId)?.abort()

export function clearChat(petId) {
  stopReply(petId)
  unread.delete(petId)
  setChat(petId, { messages: [], busy: false })
}
