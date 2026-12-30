// 共同飼主同步：把這支手機的寵物資料和伺服器上的「家庭」合併（合併規則見 merge.js）
// 會同步：寵物基本資料、日常紀錄、紀錄頁的清單與行事曆。不會同步：諮詢對話、社群貼文、紀錄頁上傳的照片
import { useEffect, useSyncExternalStore } from 'react'
import { apiPost } from './apiClient.js'
import { forgetChat } from './consultStore.js'
import { eq, merge3 } from './merge.js'
import { MAX_MEALS, addPet, getPets, historyKey, newPetCode, randomCode, setPets } from './petStore.js'
import { getNickname, setNickname } from './profile.js'

const HOME_KEY = 'meow-household'
const BASE_KEY = 'meow-sync-base'
const PENDING_KEY = 'meow-sync-pending'
const INTERVAL = 20_000

const HISTORY = [
  'meow-history', 'meow-history-seeded', 'meow-checkups', 'meow-vaccines-v2', 'meow-visits',
  'meow-diseases', 'meow-meds', 'meow-injuries', 'meow-others',
]
const DAY = /^\d{4}-\d{2}-\d{2}$/

function readJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key))
  } catch {
    return null
  }
}
const writeJSON = (key, v) => localStorage.setItem(key, JSON.stringify(v))

// ---------- 這支手機的家庭資料 ----------
const hex = (n) => randomCode(n, '0123456789abcdef')
// others：其他飼主 { id: { name } }；sharing：產生過共用碼，要定期檢查有沒有人加入
const newHome = () => ({ id: hex(32), me: hex(12), others: {}, sharing: false })

let home = readJSON(HOME_KEY)
if (!home?.id) {
  home = newHome()
  try {
    writeJSON(HOME_KEY, home)
  } catch {
    /* 存不了就只在這次開啟期間有效 */
  }
}
let state = { home, busy: false, error: '', syncedAt: 0, version: 0 }
const listeners = new Set()
function setState(patch) {
  state = { ...state, ...patch }
  listeners.forEach((fn) => fn())
}
function setHome(next) {
  writeJSON(HOME_KEY, next)
  setState({ home: next })
}
const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const useSyncState = () => useSyncExternalStore(subscribe, () => state)
export const isShared = (h) => Object.keys(h.others).length > 0

// ---------- 讀寫一隻寵物的紀錄 ----------
const isUpload = (v) => typeof v === 'string' && v.startsWith('data:')
// 上傳的報告照片太大，只留在原本的手機
const stripPhoto = (x) => (isUpload(x?.photo) ? { ...x, photo: null } : x)
const storageKey = (pet, name) => {
  if (DAY.test(name)) return `${pet.storage}-${name}`
  return HISTORY.includes(name) ? historyKey(pet, name) : null
}

function dataKeys(pet) {
  const keys = HISTORY.filter((n) => localStorage.getItem(historyKey(pet, n)) !== null)
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    const day = k.startsWith(`${pet.storage}-`) ? k.slice(pet.storage.length + 1) : ''
    if (DAY.test(day)) keys.push(day)
  }
  return keys
}

function readData(pet) {
  const data = {}
  for (const name of dataKeys(pet)) {
    const v = readJSON(storageKey(pet, name))
    if (v !== null) data[name] = Array.isArray(v) ? v.map(stripPhoto) : v
  }
  return data
}

function writeData(pet, data) {
  for (const name of dataKeys(pet)) if (!(name in data)) localStorage.removeItem(storageKey(pet, name))
  for (const [name, v] of Object.entries(data)) {
    const key = storageKey(pet, name)
    if (!key || v === null || typeof v !== 'object') continue
    const old = readJSON(key)
    // 自己手機上的報告照片接回去
    const mine = Array.isArray(old) ? old.filter((x) => isUpload(x?.photo)) : []
    writeJSON(key, mine.length && Array.isArray(v) ? v.map((x) => mine.find((o) => eq(stripPhoto(o), x)) ?? x) : v)
  }
}

function wipe(pet) {
  writeData(pet, {})
  for (const n of HISTORY) localStorage.removeItem(historyKey(pet, n))
  forgetChat(pet.id)
}

const infoOf = (pet) => {
  const info = { ...pet }
  delete info.id
  delete info.storage
  return info
}

// 別人傳來的基本資料：只收認得的欄位
function cleanInfo(i) {
  const text = (v, max) => String(v ?? '').slice(0, max)
  if (!i || !['cat', 'dog'].includes(i.species) || !DAY.test(i.birthday)) return null
  return {
    code: text(i.code, 6),
    name: text(i.name, 20) || '未命名',
    species: i.species,
    breed: text(i.breed, 20),
    birthday: i.birthday,
    photo: /^(data:image\/|\/[a-z0-9])/i.test(i.photo ?? '') ? i.photo : null,
    meals: Math.min(MAX_MEALS, Math.max(1, Math.round(Number(i.meals)) || 2)),
    sex: ['male', 'female'].includes(i.sex) ? i.sex : '',
    neutered: ['yes', 'no'].includes(i.neutered) ? i.neutered : '',
    weight: text(i.weight, 6).replace(/[^\d.]/g, ''),
    note: text(i.note, 300),
    ...(i.demo === true && { demo: true }),
  }
}

// ---------- 整份文件 ----------
const plain = (v) => JSON.parse(JSON.stringify(v))
const buildDoc = (h) =>
  plain({
    owners: { ...h.others, [h.me]: { name: getNickname(), push: h.push ?? '' } }, // push：最後一次上傳的編號
    pets: Object.fromEntries(getPets().map((p) => [p.id, { info: infoOf(p), data: readData(p) }])),
  })

function writeDoc(h, doc, now) {
  const list = []
  // 維持這支手機原本的順序，新的排後面
  const ids = [...getPets().map((p) => p.id).filter((id) => doc.pets[id]), ...Object.keys(doc.pets).filter((id) => !now.pets[id])]
  for (const id of ids) {
    const info = /^[a-z0-9]{1,24}$/.test(id) && cleanInfo(doc.pets[id].info)
    if (info) list.push({ ...info, id })
  }
  const gone = getPets().filter((p) => !doc.pets[p.id])
  if (!setPets(list)) throw new Error('手機的儲存空間不足，沒辦法存下同步的資料')
  for (const pet of getPets()) {
    const data = doc.pets[pet.id].data ?? {}
    if (!eq(data, now.pets[pet.id]?.data)) writeData(pet, data)
  }
  gone.forEach(wipe)
  writeOwners(h, doc)
}

function writeOwners(h, doc) {
  const { [h.me]: mine, ...others } = doc.owners
  if (mine?.name && mine.name !== getNickname()) setNickname(mine.name)
  setHome({ ...h, others })
}

// ---------- 同步 ----------
async function call(body, opts) {
  const res = await apiPost('/api/share', body, undefined, opts)
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || (res.status === 404 ? '找不到同步服務，請用 npm run dev 啟動 App' : `連線失敗（${res.status}）`))
  return j
}

// 正在打字、開著視窗或在諮詢頁時，先不要更新畫面，免得打到一半的內容不見
const userIsBusy = () =>
  Boolean(document.activeElement?.matches('input, textarea, select')) ||
  Boolean(document.querySelector('[aria-modal="true"], form.h-form')) ||
  window.location.pathname === '/consult'

// 上次同步之後才出現的日期，兩邊都有紀錄時從 0 次零食開始比較，才會把兩個人記的加起來
function withNewDays(base, local, remote) {
  const out = plain(base)
  for (const [id, p] of Object.entries(out.pets)) {
    for (const day of Object.keys(local.pets[id]?.data ?? {})) {
      if (DAY.test(day) && !p.data[day] && remote.pets[id]?.data?.[day]) p.data[day] = { snack: 0 }
    }
  }
  return out
}

async function cycle(h, { force = false, quiet = false, from, fresh = false } = {}) {
  for (let i = 0; i < 6; i++) {
    const saved = fresh ? null : readJSON(BASE_KEY)
    let base = saved?.home === h.id ? saved : null
    const r = await call({ action: 'pull', id: h.id, rev: base?.rev ?? -1 }, { quiet })
    if (!r.same && !r.doc && from) throw new Error('對方已經停止共享，請重新取得共用碼')
    const remote = r.same ? base.doc : r.doc
    // 上次其實有傳成功、只是沒收到回覆：改用當時傳出去的內容比較，才不會重複計算
    const pending = readJSON(PENDING_KEY)
    if (pending?.home === h.id && remote?.owners[h.me]?.push === pending.push && h.push !== pending.push) {
      h = { ...h, push: pending.push }
      base = { doc: pending.doc }
    }
    const local = buildDoc(h)
    const merged = remote ? merge3(base && withNewDays(base.doc, local, remote), local, remote) : local
    let rev = r.rev
    if (!eq(merged, remote)) {
      const push = hex(12)
      merged.owners = { ...merged.owners, [h.me]: { ...merged.owners[h.me], push } }
      save(PENDING_KEY, { home: h.id, push, doc: { ...local, owners: { ...local.owners, [h.me]: { ...local.owners[h.me], push } } } })
      const p = await call({ action: 'push', id: h.id, rev, doc: merged, from }, { quiet })
      if (p.taken) {
        setPets(getPets().map((x) => (p.taken.includes(x.id) ? { ...x, code: newPetCode() } : x)))
        continue
      }
      if (p.conflict) continue // 對方剛好也在存：重新讀取再合併一次
      rev = p.rev
      h = { ...h, push }
    }
    // 等待網路的期間，使用者可能又記了東西，再合併一次才寫回
    const now = buildDoc(h)
    const final = merge3(local, now, merged)
    if (eq(final.pets, now.pets)) {
      writeOwners(h, final)
      save(BASE_KEY, { home: h.id, rev, doc: merged })
    } else if (force || !userIsBusy()) {
      writeDoc(h, final, now)
      save(BASE_KEY, { home: h.id, rev, doc: merged })
      setState({ version: state.version + 1 }) // 讓頁面重新讀取資料
    } else {
      // 先不寫回：記住「我這份」當比較基準，下次就會把差異補上
      setHome(h)
      save(BASE_KEY, { home: h.id, rev: -1, doc: local })
    }
    localStorage.removeItem(PENDING_KEY)
    return
  }
  throw new Error('對方正在更新資料，請稍後再試')
}

function save(key, v) {
  try {
    writeJSON(key, v)
  } catch {
    throw new Error('手機的儲存空間不足，沒辦法同步')
  }
}

// 一次只跑一個，後面的排隊
let queue = Promise.resolve()
function enqueue(fn) {
  const run = queue.then(async () => {
    setState({ busy: true })
    try {
      const out = await fn()
      setState({ busy: false, error: '', syncedAt: Date.now() })
      return out
    } catch (err) {
      setState({ busy: false, error: err instanceof TypeError ? '連不上網路，稍後會再試' : err.message })
      throw err
    }
  })
  queue = run.catch(() => {})
  return run
}

export const syncNow = (opts) => enqueue(() => cycle(state.home, opts))
const autoSync = () => {
  if (!state.busy) syncNow({ quiet: true }).catch(() => {}) // 錯誤顯示在設定頁
}

// 有共同飼主：開 App、換頁、切回 App 時同步，開著時每 20 秒一次
// 只有自己：打開設定頁時才上傳，讓別人可以用寵物 ID 匯入
export function useAutoSync(pathname) {
  const active = useSyncExternalStore(subscribe, () => state.home.sharing || isShared(state.home))
  useEffect(() => {
    if (active || pathname === '/settings') autoSync()
  }, [active, pathname])
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => !document.hidden && autoSync(), INTERVAL)
    document.addEventListener('visibilitychange', autoSync)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', autoSync)
    }
  }, [active])
}

// ---------- 設定頁的動作 ----------
export const createInvite = () =>
  enqueue(async () => {
    await cycle(state.home)
    const invite = await call({ action: 'invite', id: state.home.id })
    setHome({ ...state.home, sharing: true })
    return invite
  })

// 查共用碼，回傳對方的資料給使用者確認
export async function lookupInvite(code) {
  if (isShared(state.home)) throw new Error('你已經有共同飼主了，請先「停止共享」再合併別人的資料')
  const r = await call({ action: 'join', code })
  if (r.id === state.home.id) throw new Error('這是你自己的共用碼，請輸入對方的')
  return {
    id: r.id,
    owners: Object.values(r.doc.owners).map((o) => String(o.name)),
    pets: Object.values(r.doc.pets).map((p) => String(p.info.name)),
  }
}

export const joinHome = (id) => enqueue(() => cycle({ ...state.home, id, others: {}, sharing: true }, { force: true, fresh: true, from: state.home.id }))

// 停止共享：這支手機保留一份副本，之後各記各的
export const leaveHome = () =>
  enqueue(async () => {
    await cycle(state.home, { force: true })
    await call({ action: 'leave', id: state.home.id, me: state.home.me })
    setHome(newHome())
    setPets(getPets().map((p) => ({ ...p, code: newPetCode() })))
    localStorage.removeItem(BASE_KEY)
    await cycle(state.home)
  })

// 用寵物 ID 匯入：複製一份，之後和原本的飼主各自獨立
export async function importPet(code) {
  if (getPets().some((p) => p.code === code)) throw new Error('這隻寵物已經在你的清單裡了')
  const { pet: found } = await call({ action: 'pet', code })
  const info = cleanInfo(found.info)
  if (!info) throw new Error('這隻寵物的資料不完整，沒辦法匯入')
  const pet = addPet(info)
  try {
    if (!pet) throw new Error()
    writeData(pet, found.data ?? {})
  } catch {
    if (pet) deletePet(pet)
    throw new Error('手機的儲存空間不足，沒辦法匯入')
  }
  return pet
}

export function deletePet(pet) {
  setPets(getPets().filter((p) => p.id !== pet.id))
  wipe(pet)
}
