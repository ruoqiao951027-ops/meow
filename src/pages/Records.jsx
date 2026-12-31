import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCurrentPet, usePets } from '../petStore.js'
import { ageShort } from '../petContext.js'
import { loadData, medsOf, routeOf, saveData, saveDay, todayISO } from '../calendar.js'
import { STREAK_DAYS, checkIn, getCheckin, markReminded, needsReminder } from '../checkin.js'
import './Records.css'

// 今天的日期（本地時間）；App 開著過夜，隔天回來會換成新的一天
function useToday() {
  const [day, setDay] = useState(todayISO)
  useEffect(() => {
    const check = () => setDay(todayISO())
    const timer = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return day
}

// 跑馬燈訊息，每 5 秒往左換下一則
const ANNOUNCEMENTS = [
  '今天散步了沒？',
  '又到了換毛的季節......',
  '填飽肚子世界最重要!!',
  '來量量我的體重~',
  '開心吃！快樂玩！舒服睡！',
  '每天吃飽飽來簽到領積分!',
]

const initial = {
  mood: 0,
  meals: [],
  snack: 0,
  oral: 0,
  topical: 0,
  weight: '',
  obs: { 嘔吐: false, 咳嗽: false },
  obsCount: {}, // 觀察項目的次數（選填）
}

const MEAL_NAMES = ['第一餐', '第二餐', '第三餐', '第四餐', '第五餐']

// 日常小紀錄的圖示；自填的項目對不到就用便條紙
const NOTE_ICONS = {
  內服藥: '💊', 外用藥: '🧴', 嘔吐: '🤮', 咳嗽: '😷', 拉肚子: '💩', 軟便: '💩', 便秘: '🧻',
  打噴嚏: '🤧', 流眼淚: '💧', 抓癢: '🐾', 抓耳朵: '👂', 沒食慾: '🍽️', 頻尿: '🚽', 掉毛: '🪶',
}
const MAX_COUNT = 99

const storageKeyOf = (pet, day) => `${pet.storage}-${day}`

function loadState(pet, day) {
  const fresh = { ...initial, meals: Array(pet.meals).fill(false) }
  try {
    const saved = JSON.parse(localStorage.getItem(storageKeyOf(pet, day)))
    if (!saved) return fresh
    // obs 另外合併，舊資料也能補上新的預設觀察項目
    const obs = { ...initial.obs, ...saved.obs }
    // 已移除的預設項目：沒用過就從舊資料拿掉
    for (const removed of ['掉毛', '頻尿']) if (obs[removed] === false && !saved.obsCount?.[removed]) delete obs[removed]
    // 餐數以寵物設定為準
    const meals = Array.from({ length: pet.meals }, (_, i) => Boolean(saved.meals?.[i]))
    return { ...fresh, ...saved, obs, meals }
  } catch {
    return fresh
  }
}

// 狗腳印：橢圓腳趾分得較開
function DogPaw({ className = 'paw' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <ellipse cx="6" cy="9" rx="2.2" ry="2.8" />
      <ellipse cx="10" cy="5.5" rx="2.2" ry="2.8" />
      <ellipse cx="14.5" cy="5.5" rx="2.2" ry="2.8" />
      <ellipse cx="18.5" cy="9" rx="2.2" ry="2.8" />
      <path d="M12.2 11c3 0 6 3.6 6 6.4 0 2-1.6 2.8-3.2 2.8-1.2 0-1.9-.6-2.8-.6s-1.6.6-2.8.6c-1.6 0-3.2-.8-3.2-2.8 0-2.8 3-6.4 6-6.4z" />
    </svg>
  )
}

// 貓掌：圓圓的腳趾靠攏，肉球下緣三瓣
function CatPaw({ className = 'paw' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="5.6" cy="10.6" r="2.4" />
      <circle cx="9.6" cy="6.6" r="2.5" />
      <circle cx="14.4" cy="6.6" r="2.5" />
      <circle cx="18.4" cy="10.6" r="2.4" />
      <path d="M12 11.6c2.6 0 5.6 2.6 5.6 5.4 0 1.9-1.3 3-2.8 3-.8 0-1.3-.4-1.6-.4-.3 0-.6.6-1.2.6s-.9-.6-1.2-.6c-.3 0-.8.4-1.6.4-1.5 0-2.8-1.1-2.8-3 0-2.8 3-5.4 5.6-5.4z" />
    </svg>
  )
}

// 飯碗：還沒吃是空碗，吃完裝滿飼料
function Bowl({ full }) {
  return (
    <svg viewBox="0 0 64 46" className="bowl" aria-hidden="true">
      {full && (
        <g className="bowl-food">
          <path d="M11 19C13 9 22 5 32 5s19 4 21 14z" />
          <circle cx="22" cy="14" r="2.4" />
          <circle cx="32" cy="10" r="2.4" />
          <circle cx="42" cy="14" r="2.4" />
          <circle cx="32" cy="16" r="2.4" />
        </g>
      )}
      <path className="bowl-body" d="M9 19h46l5 19a4 4 0 0 1-4 5H8a4 4 0 0 1-4-5z" />
      <rect className="bowl-rim" x="5" y="16" width="54" height="6" rx="3" />
    </svg>
  )
}

// 零食：狗是骨頭、貓是小魚
function Treat({ species }) {
  return (
    <svg viewBox="0 0 32 20" className="treat" aria-hidden="true">
      {species === 'dog' ? (
        <path d="M9 7h14a4 4 0 1 1 5 3 4 4 0 1 1-5 3H9a4 4 0 1 1-5-3 4 4 0 1 1 5-3z" />
      ) : (
        <>
          <path d="M3 10C8 2 18 2 23 9l6-5c-1 4-1 8 0 12l-6-5C18 18 8 18 3 10z" />
          <circle className="treat-eye" cx="9" cy="8.5" r="1.3" />
        </>
      )}
    </svg>
  )
}

// 小紀錄方塊：點圖示加一次，點錯按「−」減回來
function CountTile({ label, count, onChange }) {
  return (
    <li className={`tile ${count ? 'on' : ''}`}>
      <button
        type="button"
        className="tile-add"
        onClick={() => onChange(Math.min(count + 1, MAX_COUNT))}
        aria-label={`${label}加一次，目前 ${count} 次`}
      >
        <span className="tile-icon" aria-hidden="true">{NOTE_ICONS[label] ?? '📝'}</span>
        <span className="tile-name">{label}</span>
      </button>
      <div className="tile-foot">
        {count > 0 && (
          <button type="button" className="tile-minus" onClick={() => onChange(count - 1)} aria-label={`${label}減一次`}>−</button>
        )}
        <span><b>{count}</b>{count < 10 && <span className="tile-unit"> 次</span>}</span>
      </div>
    </li>
  )
}

// 不可復原的操作前再確認一次
function ConfirmDialog({ message, species, onOk, onCancel }) {
  const Paw = species === 'dog' ? DogPaw : CatPaw
  return (
    <div className="confirm-backdrop" onClick={onCancel}>
      <div className="confirm" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <Paw className="confirm-paw" />
        <p className="confirm-msg">{message}</p>
        <div className="confirm-actions">
          <button type="button" className="confirm-cancel" onClick={onCancel}>取消</button>
          <button type="button" className="confirm-ok" onClick={onOk} autoFocus>確認</button>
        </div>
      </div>
    </div>
  )
}

// 每日簽到：提醒（還沒簽）或完成（+10，連續 7 天再加碼）
function CheckinDialog({ info, onClose }) {
  const done = info.type === 'done'
  const left = STREAK_DAYS - (info.streak % STREAK_DAYS)
  return (
    <div className="confirm-backdrop" onClick={onClose}>
      <div className="confirm checkin" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <span className="checkin-icon" aria-hidden="true">{done ? '🎉' : '📅'}</span>
        <p className="confirm-msg">{done ? '今日已簽到！' : '今日尚未簽到'}</p>
        {done ? (
          <>
            <p className="checkin-gain">積分 +{info.gained}</p>
            {info.bonus > 0 && <p className="checkin-bonus">連續簽到 {info.streak} 天，額外 +{info.bonus}！</p>}
          </>
        ) : (
          <p className="checkin-sub">完成一次餵食確認以簽到</p>
        )}
        <p className="checkin-points">
          目前簽到積分：<b>{info.points}</b>
        </p>
        {info.streak > 0 && (
          <p className="checkin-streak">
            已連續簽到 {info.streak} 天，再 {left} 天可額外 +30 積分
          </p>
        )}
        <button type="button" className="confirm-ok" onClick={onClose} autoFocus>{done ? '太好了' : '知道了'}</button>
      </div>
    </div>
  )
}

function AnnouncementBar() {
  const [index, setIndex] = useState(0)
  const [animate, setAnimate] = useState(true)

  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden) return // 分頁在背景時不前進
      setAnimate(true)
      setIndex((i) => Math.min(i + 1, ANNOUNCEMENTS.length))
    }, 5000)
    return () => clearInterval(id)
  }, [])

  // 滑到尾端那份「第一則」後，無動畫跳回開頭。
  // 用計時器而不是 transitionend：背景分頁不會觸發 transitionend，會讓 index 一路超出而變空白。
  useEffect(() => {
    if (index !== ANNOUNCEMENTS.length) return
    const t = setTimeout(() => {
      setAnimate(false)
      setIndex(0)
    }, 700)
    return () => clearTimeout(t)
  }, [index])

  // 尾端放一份第一則，滑到後無動畫跳回開頭，達成無縫循環
  const items = [...ANNOUNCEMENTS, ANNOUNCEMENTS[0]]

  return (
    <div className="announce" role="status" aria-live="polite">
      <DogPaw />
      <div className="announce-window">
        <ul
          className="announce-track"
          style={{ transform: `translateX(-${index * 100}%)`, transition: animate ? undefined : 'none' }}
        >
          {items.map((t, i) => (
            <li key={i} aria-hidden={i !== index}>{t}</li>
          ))}
        </ul>
      </div>
      <CatPaw />
    </div>
  )
}

// 今天的預定事項（和紀錄頁的月曆同一份資料）：做完打勾；今天沒有就不顯示
function TodayEvents({ pet, day, onMed }) {
  const [events, setEvents] = useState(() => {
    const data = loadData(pet)
    saveData(pet, data) // 第一次讀取補進來的內容要存起來
    return data[day]?.events ?? []
  })
  if (!events.length) return null

  const toggle = (i) => {
    const next = events.map((e, j) => (j === i ? { ...e, done: !e.done } : e))
    if (!saveDay(pet, day, () => ({ events: next }))) return
    setEvents(next)
    const med = events[i].tag && medsOf(pet).find((m) => m.id === events[i].tag)
    if (med) onMed(routeOf(med), next[i].done ? 1 : -1)
  }
  // 照時間排，沒填時間的放最前面
  const sorted = events.map((e, i) => ({ e, i })).sort((a, b) => (a.e.time ?? '').localeCompare(b.e.time ?? ''))

  return (
    <div className="panel todo" role="group" aria-label={`${pet.name}今天的預定事項`}>
      <ul className="todo-list">
        {sorted.map(({ e, i }) => (
          <li key={i}>
            <label className={e.done ? 'done' : ''}>
              <input type="checkbox" checked={Boolean(e.done)} onChange={() => toggle(i)} />
              <span className="todo-icon" aria-hidden="true">{e.icon}</span>
              {e.time && <span className="todo-time">{e.time}</span>}
              <span className="todo-title">{e.title}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  )
}

// 一隻寵物的卡片（名字、餵食、今天的預定事項、小紀錄）：每隻各自保存當天的紀錄
function PetSheet({ pet, day, onConfirm, onMealDone }) {
  const [s, setS] = useState(() => loadState(pet, day))
  const [newObs, setNewObs] = useState('')
  const set = (patch) => setS((prev) => ({ ...prev, ...patch }))

  useEffect(() => {
    try {
      localStorage.setItem(storageKeyOf(pet, day), JSON.stringify(s))
    } catch {
      /* 儲存失敗時忽略 */
    }
  }, [pet, day, s])

  // 用藥打勾：內服藥或外用藥加一次；取消打勾減回來
  const addMed = (route, n) => setS((p) => ({ ...p, [route]: Math.min(MAX_COUNT, Math.max(0, p[route] + n)) }))

  const nextMeal = s.meals.indexOf(false)
  const mealNames = MEAL_NAMES.slice(0, pet.meals)
  const eaten = s.meals.filter(Boolean).length

  // 照順序記下一餐
  const askMeal = () => {
    const i = nextMeal
    if (i < 0) return
    onConfirm({
      species: pet.species,
      message: `${pet.name} 吃完${mealNames[i]}了嗎？`,
      action: () => {
        setS((p) => ({ ...p, meals: p.meals.map((v, j) => (j === i ? true : v)) }))
        onMealDone()
      },
    })
  }

  const askSnack = () =>
    onConfirm({
      species: pet.species,
      message: `${pet.name} 又吃了一次零食？`,
      action: () => setS((p) => ({ ...p, snack: p.snack + 1 })),
    })

  // 有標記但沒填次數的舊紀錄算 1 次
  const obsCountOf = (k) => (s.obs[k] ? Number(s.obsCount[k]) || 1 : 0)
  const setObs = (k, n) =>
    setS((p) => ({
      ...p,
      obs: { ...p.obs, [k]: n > 0 },
      obsCount: { ...p.obsCount, [k]: n > 0 ? String(n) : '' },
    }))

  // 自填的項目：減到 0 次就不顯示（紀錄裡留著「沒有」，和共同飼主同步時才不會又跑回來）
  const customObs = Object.keys(s.obs).filter((k) => !(k in initial.obs) && obsCountOf(k) > 0)

  const addObs = () => {
    const t = newObs.trim()
    if (!t) return
    setObs(t, Math.min(obsCountOf(t) + 1, MAX_COUNT)) // 新的從 1 次開始；已經有的就再加一次
    setNewObs('')
  }

  return (
      <section className="sheet">
        {/* 基本資料（由設定分頁帶入）：整塊都能點，進入詳細資料 */}
        <Link className="profile" to="/records/health" state={{ inApp: true }} draggable={false} aria-label={`查看${pet.name}的病史、體檢、當月匯表和設定`}>
          <div className="photo">
            {pet.photo ? <img src={pet.photo} alt={pet.name} /> : <span className="photo-empty">photo</span>}
          </div>
          <div className="profile-info">
            <p className="pet-name">{pet.name}</p>
            <p className="pet-meta">
              <span className="meta-breed">{pet.breed}</span>
              <span className="meta-age">{ageShort(pet.birthday)}</span>
            </p>
          </div>
          <span className="pet-more">
            <span>詳細資料</span>
            <b className="pet-arrow" aria-hidden="true">›</b>
          </span>
        </Link>

        {/* 餵食：按「吃了一餐」記一餐、按「又吃零食」記一次零食 */}
        <div className="panel feed">
          <div className="meal">
            <button type="button" className="stamp stamp-sm stamp-meal" onClick={askMeal} disabled={nextMeal < 0}>
              <span>吃了</span>
              <span>一餐</span>
            </button>
            <div className="meal-info">
              <p className="snack-count">
                吃飯 <b>{eaten}</b> / {pet.meals} 餐
                {nextMeal < 0 && <span className="meal-full">吃飽了！</span>}
              </p>
              <ul className="bowls">
                {mealNames.map((m, i) => (
                  <li key={m} className={s.meals[i] ? 'on' : ''} aria-label={`${m}：${s.meals[i] ? '吃完了' : '還沒吃'}`}>
                    <Bowl full={s.meals[i]} />
                    <span className="bowl-name">{m}</span>
                    {s.meals[i] && <span className="bowl-check" aria-hidden="true">✓</span>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="snack">
            <button type="button" className="stamp stamp-sm stamp-yellow" onClick={askSnack} aria-label="記錄一次零食">
              <span>又吃</span>
              <span>零食</span>
            </button>
            <div className="snack-info">
              <p className="snack-count">
                零食 <b>{s.snack}</b> 次
              </p>
              <div className="treats" aria-hidden="true">
                {/* 吃幾次畫幾個，最多 5 個；還沒吃就留空 */}
                {Array.from({ length: Math.min(s.snack, 10) }, (_, i) => (
                  <span key={i}><Treat species={pet.species} /></span>
                ))}
                {s.snack > 10 && <b>+{s.snack - 10}</b>}
              </div>
            </div>
          </div>
        </div>

        <TodayEvents pet={pet} day={day} onMed={addMed} />

        {/* 日常小紀錄 */}
        <div className="panel notes" role="group" aria-label={`${pet.name}今天的身體狀況`}>
          <ul className="tiles">
            <CountTile label="內服藥" count={s.oral} onChange={(n) => set({ oral: n })} />
            <CountTile label="外用藥" count={s.topical} onChange={(n) => set({ topical: n })} />
            {Object.keys(initial.obs).map((k) => (
              <CountTile key={k} label={k} count={obsCountOf(k)} onChange={(n) => setObs(k, n)} />
            ))}
          </ul>
          {/* 體重和自填輸入格固定在這一排，自填的項目往下加，不會擠到它們 */}
          <div className="notes-foot">
            <label className={`tile weight ${s.weight ? 'on' : ''}`}>
              <span className="tile-icon" aria-hidden="true">⚖️</span>
              <span className="tile-name">體重</span>
              <input
                inputMode="decimal"
                value={s.weight}
                placeholder="0.0"
                onChange={(e) => set({ weight: e.target.value.replace(/[^\d.]/g, '') })}
              />
              <span>kg</span>
            </label>
            <form
              className="obs-add"
              onSubmit={(e) => {
                e.preventDefault()
                addObs()
              }}
            >
              <input value={newObs} onChange={(e) => setNewObs(e.target.value)} placeholder="自填" aria-label="自填狀況" />
              <button type="submit" aria-label="新增觀察">+</button>
            </form>
          </div>
          {customObs.length > 0 && (
            <ul className="tiles tiles-own">
              {customObs.map((k) => (
                <CountTile key={k} label={k} count={obsCountOf(k)} onChange={(n) => setObs(k, n)} />
              ))}
            </ul>
          )}
        </div>

      </section>
  )
}

export default function Records() {
  const pets = usePets()
  const day = useToday()
  const [page, setPage] = useCurrentPet() // 與紀錄頁同步
  const [drag, setDrag] = useState(0) // 手指拖曳中的位移（px）
  const [confirm, setConfirm] = useState(null) // { message, species, action }
  // 今天第一次打開、還沒簽到 → 先跳提醒
  const [checkin, setCheckin] = useState(() => (needsReminder() ? { type: 'remind', ...getCheckin() } : null))
  const touch = useRef(null)
  const pagerRef = useRef(null)
  const dotsRef = useRef(null)
  const [over, setOver] = useState(false) // 內容是不是滑到數字按鈕後面了

  useEffect(() => {
    const pager = pagerRef.current
    const dots = dotsRef.current
    const check = () => setOver(pager.getBoundingClientRect().bottom > dots.getBoundingClientRect().top + 1)
    const ro = new ResizeObserver(check) // 內容變長變短、換寵物
    ro.observe(pager)
    window.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    return () => {
      ro.disconnect()
      window.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
    }
  }, [])

  useEffect(() => {
    if (checkin?.type === 'remind') markReminded()
  }, [checkin])

  // 當天第一次餵食確認 = 簽到
  const onMealDone = () => {
    const r = checkIn()
    if (r) setCheckin({ type: 'done', ...r })
  }

  const goTo = (i) => setPage(i)

  // 左右滑動切換寵物；先判斷方向，垂直滑動時不干擾頁面捲動
  const onTouchStart = (e) => {
    const t = e.touches[0]
    touch.current = { x: t.clientX, y: t.clientY, axis: null }
  }
  const onTouchMove = (e) => {
    const st = touch.current
    if (!st) return
    const t = e.touches[0]
    const dx = t.clientX - st.x
    const dy = t.clientY - st.y
    if (!st.axis && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) st.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    if (st.axis !== 'x') return
    const atEdge = (page === 0 && dx > 0) || (page === pets.length - 1 && dx < 0)
    setDrag(atEdge ? dx / 4 : dx) // 第一頁 / 最後一頁拉不動，給一點彈性
  }
  const onTouchEnd = () => {
    const st = touch.current
    if (st?.axis === 'x' && Math.abs(drag) > 60) goTo(page + (drag < 0 ? 1 : -1))
    setDrag(0)
    touch.current = null
  }

  return (
    <div className={`records ${pets[page]?.photo ? 'has-photo' : ''}`}>
      {/* 背景：上面是色塊；下面在寵物有照片時是淡淡的照片，沒有照片時也是色塊。換寵物時慢慢換過去 */}
      <div className="blobs" aria-hidden="true">
        {pets.map((p, i) => p.photo && <img key={p.id} className={`pet-bg ${i === page ? 'on' : ''}`} src={p.photo} alt="" />)}
        <svg className="blob blob-coral" viewBox="0 0 200 160"><path d="M0 0h200c-6 40-40 52-78 58-44 7-58 44-82 86C28 162 10 160 0 156z" /></svg>
        <svg className="blob blob-yellow" viewBox="0 0 200 140"><path d="M0 0h200v128c-30 18-62 0-80-24C98 76 60 70 30 44 12 28 2 14 0 0z" /></svg>
        <svg className="blob blob-blue" viewBox="0 0 120 220"><path d="M120 0v220H40c-24-24-6-56 18-80 22-22 4-56 20-90C88 28 104 8 120 0z" /></svg>
        <svg className="blob blob-green" viewBox="0 0 200 110"><path d="M0 0c30 10 52 40 86 54 34 14 80 14 114 56H0z" /></svg>
        <DogPaw className="paw-deco p1" />
        <CatPaw className="paw-deco p2" />
        <CatPaw className="paw-deco p3" />
      </div>

      <header className="top">
        <h1 className="page-title">
          <span className="page-date">{new Date().getMonth() + 1}/{new Date().getDate()}</span>
          <span className="page-weekday">週{'日一二三四五六'[new Date().getDay()]}</span>
        </h1>
        <AnnouncementBar />
      </header>

      <div
        ref={pagerRef}
        className="pet-pager"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        <div
          className="pet-track"
          style={{
            transform: `translateX(calc(${-page * 100}% + ${drag}px))`,
            transition: drag ? 'none' : undefined,
          }}
        >
          {pets.map((p, i) => (
            <div key={p.id} className="pet-slide" aria-hidden={i !== page} inert={i !== page}>
              <PetSheet
                key={day}
                day={day}
                pet={p}
                onConfirm={setConfirm}
                onMealDone={onMealDone}
              />
            </div>
          ))}
        </div>
      </div>

      <nav ref={dotsRef} className={`pet-dots ${over ? 'over' : ''}`} aria-label="切換寵物">
        {pets.map((p, i) => (
          <button
            key={p.id}
            type="button"
            className={i === page ? 'on' : ''}
            onClick={() => goTo(i)}
            aria-label={`第 ${i + 1} 頁：${p.name}`}
            aria-current={i === page ? 'page' : undefined}
          >
            {i + 1}
          </button>
        ))}
      </nav>

      {confirm && (
        <ConfirmDialog
          message={confirm.message}
          species={confirm.species}
          onCancel={() => setConfirm(null)}
          onOk={() => {
            confirm.action()
            setConfirm(null)
          }}
        />
      )}

      {checkin && !confirm && <CheckinDialog info={checkin} onClose={() => setCheckin(null)} />}
    </div>
  )
}
