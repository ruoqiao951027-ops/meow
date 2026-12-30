// 寵物的行事曆：{ '2026-12-03': { events: [{ time, icon, title, tag?, dose?, done? }], diary } }
// tag 是用藥提醒的藥，dose 是當天第幾次（一天吃好幾次才有），done 是在日常頁打過勾；紀錄頁和日常頁共用
import { historyKey } from './petStore.js'
import { seedList } from './petSeed.js'
import { DOG } from './pages/historyDogData.js'

export const pad = (n) => String(n).padStart(2, '0')
export const keyOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`

// 假資料：貓的兩種月份樣板（狗的在 historyDogData.js）；12 月用冬天／聖誕版，其他月份用一般版
const CAT_CALENDAR = {
  normal: (k) => ({
    [k(2)]: {
      events: [{ time: '14:30', icon: '💉', title: '要打狂犬病疫苗。' }],
      diary: '今天超乖，不知道吃錯什麼藥。\n結果一回家就一直暗示要吃肉泥......',
    },
    [k(6)]: { events: [{ time: '10:00', icon: '🩺', title: '年度健康檢查' }] },
    [k(7)]: { diary: '下午一直趴在窗邊曬太陽，叫她都不理我。' },
    [k(9)]: { diary: '早上吐了一次毛球，之後精神都還不錯。' },
    [k(13)]: { events: [{ time: '20:00', icon: '💊', title: '餵體內外驅蟲藥' }] },
    [k(15)]: { diary: '新的逗貓棒大成功，玩到氣喘吁吁。' },
    [k(17)]: { events: [{ time: '19:00', icon: '🩹', title: '傷口換藥' }], diary: '換藥時有點抗拒，用零食收買成功。' },
    [k(18)]: { diary: '今天食慾很好，三餐都吃光光。' },
    [k(20)]: { events: [{ time: '15:00', icon: '🛁', title: '美容洗澡' }] },
    [k(25)]: { events: [{ time: '11:00', icon: '✂️', title: '剪指甲' }] },
  }),
  winter: (k) => ({
    [k(3)]: { diary: '天氣變冷，整天窩在電暖器旁邊不想動。' },
    [k(6)]: { diary: '新買的貓抓板很受歡迎，一直在上面磨爪。' },
    [k(9)]: { events: [{ time: '10:00', icon: '🩺', title: '回診：驗血＋驗尿' }], diary: '最近喝水變多、體重有點掉，帶去給醫生看看。' },
    [k(13)]: { events: [{ time: '20:00', icon: '💊', title: '餵體內外驅蟲藥' }] },
    [k(16)]: { diary: '把紙箱鋪上毛毯，她馬上進去睡了一整個下午。' },
    [k(18)]: { events: [{ time: '19:30', icon: '📌', title: '看驗血報告' }] },
    [k(20)]: { events: [{ time: '15:00', icon: '🛁', title: '美容洗澡' }] },
    [k(24)]: { events: [{ time: '', icon: '✨', title: '聖誕夜' }], diary: '戴上麋鹿頭套拍照，拍完馬上甩掉😂' },
    [k(27)]: { events: [{ time: '11:00', icon: '✂️', title: '剪指甲' }] },
    [k(31)]: { diary: '跨年煙火有點嚇到，躲在床底下，陪她到睡著。' },
  }),
}

// 某隻寵物某個月的預設內容：示範寵物有假資料，其他寵物只有生日
function monthSeed(pet, y, m) {
  const k = (d) => keyOf(y, m, d)
  const tpl = m === 11 ? 'winter' : 'normal'
  const data = pet.demo ? (pet.species === 'dog' ? DOG.calendar[tpl] : CAT_CALENDAR[tpl])(k) : {}
  const birth = new Date(pet.birthday)
  if (birth.getMonth() === m) {
    const bd = k(birth.getDate())
    const age = y - birth.getFullYear()
    data[bd] = {
      events: [...(data[bd]?.events ?? []), { time: '', icon: '✨', title: `${pet.name} 生日！` }],
      ...(pet.demo && { diary: data[bd]?.diary ?? `${age} 歲生日快樂！吃了一整份生日蛋糕，還想要。` }),
    }
  }
  return data
}

// 假資料涵蓋「上個月＋這個月」，月曆往前翻一個月也有內容
function seedMonths() {
  const now = new Date()
  return [-1, 0].map((o) => {
    const d = new Date(now.getFullYear(), now.getMonth() + o, 1)
    return [d.getFullYear(), d.getMonth()]
  })
}

// 讀取行事曆；新的月份還沒補過假資料時，只補「那天還沒有內容」的日子，不會蓋掉使用者自己記的
export function loadData(pet) {
  const seededKey = historyKey(pet, 'meow-history-seeded')
  let data = null
  let seeded = []
  try {
    data = JSON.parse(localStorage.getItem(historyKey(pet, 'meow-history')))
    seeded = JSON.parse(localStorage.getItem(seededKey)) ?? []
  } catch {
    /* 讀不到就用假資料 */
  }
  data = data ?? {}
  for (const [y, m] of seedMonths()) {
    const mk = `${y}-${pad(m + 1)}`
    if (seeded.includes(mk)) continue
    for (const [day, entry] of Object.entries(monthSeed(pet, y, m))) if (!data[day]) data[day] = entry
    seeded.push(mk)
  }
  try {
    localStorage.setItem(seededKey, JSON.stringify(seeded))
  } catch {
    /* 存不了下次再補 */
  }
  return splitDoses(data, medsOf(pet))
}

export const isoOf = (d) => keyOf(d.getFullYear(), d.getMonth(), d.getDate())
export const todayISO = () => isoOf(new Date())

export function saveData(pet, data) {
  return store(historyKey(pet, 'meow-history'), data)
}

// 存檔；手機空間不夠時回傳 false
export function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

// 修改一隻寵物某一天的行程或日常小紀錄
export function saveDay(pet, dateKey, change) {
  const data = loadData(pet)
  return saveData(pet, { ...data, [dateKey]: { ...data[dateKey], ...change(data[dateKey]) } })
}

// 用藥是內服（oral）還是外用（topical）；沒選過的從藥名猜
export const routeOf = (med) => med.route || (/藥水|藥膏|滴劑|軟膏|噴劑|外用|洗劑/.test(med.name) ? 'topical' : 'oral')

// ---------- 用藥提醒 ----------
export function medsOf(pet) {
  try {
    return JSON.parse(localStorage.getItem(historyKey(pet, 'meow-meds'))) ?? seedList(pet, 'meds')
  } catch {
    return []
  }
}

export const MAX_DOSES = 6
// 一天要吃幾次：每次在月曆上各一筆，可以分開打勾（每週、每月的還是一筆）
export const dosesOf = (med) => (med.every === '每天' ? Math.min(MAX_DOSES, Math.max(1, Number(med.times) || 1)) : 1)

// 每次的時間；沒有各自填過的話，從第一次開始平均排在 12 小時內（兩次是 09:00、21:00）
export function clockOf(med) {
  const n = dosesOf(med)
  if (n < 2 || !med.time) return Array(n).fill(med.time ?? '')
  if (med.clock?.length === n) return [...med.clock]
  const [h, min] = med.time.split(':').map(Number)
  return Array.from({ length: n }, (_, i) => {
    const t = (h * 60 + min + Math.round((720 * i) / (n - 1))) % 1440
    return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`
  })
}

// 一天份的提醒
function doseEvents(med) {
  const base = { icon: '💊', tag: med.id }
  if (dosesOf(med) < 2) return [{ ...base, time: med.time, title: `${med.name}（${med.every} ${med.times} 次）` }]
  return clockOf(med).sort().map((time, i) => ({ ...base, time, title: `${med.name}（第 ${i + 1} 次）`, dose: i + 1 }))
}

// 以前一天吃好幾次的藥只有一筆，讀取時拆開；打過勾的算第 1 次
function splitDoses(data, meds) {
  const multi = new Map(meds.filter((m) => m.remind && dosesOf(m) > 1).map((m) => [m.id, m]))
  if (!multi.size) return data
  return Object.fromEntries(
    Object.entries(data).map(([day, entry]) => {
      const old = (e) => multi.has(e.tag) && !e.dose
      if (!entry.events?.some(old)) return [day, entry]
      const events = entry.events.flatMap((e) =>
        old(e) ? doseEvents(multi.get(e.tag)).map((x) => (e.done && x.dose === 1 ? { ...x, done: true } : x)) : [e],
      )
      return [day, { ...entry, events }]
    }),
  )
}

// 從開始日期（沒填就今天）產生行事曆提醒。有療程天數就排完整個療程；固定用藥排到今天之後一段時間
function reminderEvents(med) {
  const [y, m, d] = (med.start || todayISO()).split('-').map(Number)
  // 第 i 次是哪一天；每月的遇到沒有 31 號的月份就用最後一天
  const nth = (i) => {
    if (med.every === '每天') return new Date(y, m - 1, d + i)
    if (med.every === '每週') return new Date(y, m - 1, d + i * 7)
    return new Date(y, m - 1 + i, Math.min(d, new Date(y, m + i, 0).getDate()))
  }
  const days = Number(med.days) || 0
  const from = new Date(y, m - 1, d)
  const base = Math.max(from, new Date().setHours(0, 0, 0, 0)) // 固定用藥：從今天（或之後的開始日）再往後排
  const ahead = { 每天: 29, 每週: 49, 每月: 155 }[med.every]
  const count = { 每天: days, 每週: Math.ceil(days / 7), 每月: Math.max(1, Math.ceil(days / 30)) }[med.every]
  const oldest = new Date().setFullYear(new Date().getFullYear() - 1) // 太久以前的不排，免得塞滿手機
  const out = []
  for (let i = 0; days ? i < count : nth(i) - base <= ahead * 86400000; i++) {
    if (nth(i) < oldest) continue
    for (const ev of doseEvents(med)) out.push({ key: isoOf(nth(i)), ev })
  }
  return out
}

// 拿掉某個用藥在行事曆上的提醒
export function withoutReminders(data, id) {
  const next = {}
  Object.entries(data).forEach(([k, v]) => {
    const events = v.events?.filter((e) => e.tag !== id)
    const entry = { ...v, events }
    if (!events?.length) delete entry.events
    if (entry.events || entry.diary) next[k] = entry
  })
  return next
}

// 新增或修改用藥後，把行事曆上的提醒換成最新的
export function withReminders(data, med) {
  const next = withoutReminders(data, med.id)
  const isMine = (e) => e.tag === med.id
  if (!med.remind) return next
  // 以前新增的用藥沒有記開始日期：沿用月曆上最早的那天，修改時日期才不會跑掉
  const first = Object.keys(data).filter((k) => data[k].events?.some(isMine)).sort()[0]
  reminderEvents({ ...med, start: med.start || first }).forEach(({ key, ev }) => {
    const done = data[key]?.events?.some((e) => isMine(e) && e.done && (e.dose ?? 1) === (ev.dose ?? 1)) // 日常頁打過勾的要留著
    next[key] = { ...next[key], events: [...(next[key]?.events ?? []), done ? { ...ev, done } : ev] }
  })
  return next
}
