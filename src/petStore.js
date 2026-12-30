import { useSyncExternalStore } from 'react'

// 寵物清單：在「設定」分頁新增、修改、刪除，存在這支手機上
// 還沒存過時用這兩隻示範寵物；demo：紀錄頁、健康週報會補上假資料（自己新增的寵物不會）
// breed：品種名（目前先填米克斯，可以在設定頁改成實際品種）
// storage：日常頁的存檔前綴；第一隻沿用原本的 key，舊資料不會遺失
const DEFAULTS = [
  { id: 'stacey', name: 'Stacey', species: 'cat', breed: '米克斯貓', birthday: '2020-11-14', photo: '/stacey.webp', meals: 3, neutered: 'yes', demo: true },
  { id: 'mochi', name: '年糕', species: 'dog', breed: '米克斯狗', birthday: '2022-09-15', photo: null, meals: 2, neutered: 'yes', demo: true },
]
export const MAX_MEALS = 5

const LIST_KEY = 'meow-pets'
const CURRENT_KEY = 'meow-current-pet'
const listeners = new Set()

// 紀錄頁各清單的存檔 key：Stacey 沿用原本的 key，舊資料不會遺失；其他寵物加後綴（v2：改用狗狗假資料）
export const historyKey = (pet, base) => (pet.id === 'stacey' ? base : `${base}-${pet.id}-v2`)

// 亂數代碼；http 網址（手機連電腦測試）沒有 crypto.randomUUID，所以用 getRandomValues
export function randomCode(length, alphabet) {
  return Array.from(crypto.getRandomValues(new Uint32Array(length)), (n) => alphabet[n % alphabet.length]).join('')
}
export const newPetCode = () => randomCode(6, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') // 給人看的寵物 ID
const newPetId = () => `p${randomCode(12, 'abcdefghijklmnopqrstuvwxyz0123456789')}` // 程式內部用

const withStorage = (p) => ({ ...p, storage: p.id === 'stacey' ? 'meow-records' : `meow-records-${p.id}` })

function writeList(list) {
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

function readList() {
  try {
    const saved = JSON.parse(localStorage.getItem(LIST_KEY))
    if (Array.isArray(saved)) return saved.map(withStorage)
  } catch {
    /* 讀不到就用預設 */
  }
  const list = DEFAULTS.map((p) => withStorage({ ...p, code: newPetCode() }))
  writeList(list) // 寵物 ID 要固定下來
  return list
}

function readCurrent() {
  try {
    return Number(localStorage.getItem(CURRENT_KEY)) || 0
  } catch {
    return 0
  }
}

let pets = readList()
const clampIdx = (i) => Math.max(0, Math.min(pets.length - 1, Number.isInteger(i) ? i : 0))
let current = clampIdx(readCurrent())

const emit = () => listeners.forEach((fn) => fn())
function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const getPets = () => pets
export const usePets = () => useSyncExternalStore(subscribe, getPets)

// 整份換掉；目前選中的寵物不變（被刪掉的話換成鄰近的）。存不下時回傳 false，清單維持原樣
export function setPets(list) {
  if (!writeList(list)) return false
  const id = pets[current]?.id
  pets = list.map(withStorage)
  const i = pets.findIndex((p) => p.id === id)
  current = clampIdx(i >= 0 ? i : current)
  emit()
  return true
}

export function addPet(info) {
  const pet = withStorage({ ...info, id: newPetId(), code: newPetCode() })
  return setPets([...pets, pet]) ? pet : null
}

export const updatePet = (id, patch) => setPets(pets.map((p) => (p.id === id ? { ...p, ...patch } : p)))

// 目前選中的寵物：日常頁、紀錄頁、諮詢頁共用，切換其中一邊另一邊也會跟著變
export function setCurrentPet(i) {
  const next = clampIdx(i)
  if (next === current) return
  current = next
  try {
    localStorage.setItem(CURRENT_KEY, String(next))
  } catch {
    /* 忽略 */
  }
  emit()
}

export function useCurrentPet() {
  const idx = useSyncExternalStore(subscribe, () => current)
  return [idx, setCurrentPet]
}
