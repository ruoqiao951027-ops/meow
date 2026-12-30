import { useCallback, useEffect, useRef, useState } from 'react'
import { useCurrentPet, usePets } from '../petStore.js'
import { buildPetContext, latestWeight } from '../petContext.js'
import { VoiceButton } from '../VoiceInput.jsx'
import { candidatesText, matchFoods } from '../foodMatch.js'
import { DATA_DATE, FLAG_LABEL, PRODUCTS, TYPE_LABEL, feedingText, findProduct, nutritionText, productUrl, rxLabel, speciesLabel } from '../data/royalCanin.js'
import { MIN_DAYS, healthStats, healthStatsText, recentSnackAvg } from '../healthReport.js'
import HealthCard from './HealthCard.jsx'
import { consumeSwipeDir, useSwipePet } from '../useSwipePet.js'
import { clearChat, sendMessage, setViewing, stopReply, useChat } from '../consultStore.js'
import Disclaimer, { DISCLAIMER } from '../Disclaimer.jsx'
import Sheet from '../components/Sheet.jsx'
import './Consult.css'

// AI 回答最後一行「推薦商品：AN24、DR25」→ 拆出來顯示成商品卡片
function splitProducts(text) {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].replace(/\*/g, '').trim().match(/^推薦商品[:：]\s*(.*)$/)
    if (!m) continue
    const codes = m[1].split(/[、,，\s]+/).filter((c) => c && findProduct(c))
    return { body: [...lines.slice(0, i), ...lines.slice(i + 1)].join('\n'), codes: [...new Set(codes)] }
  }
  return { body: text, codes: [] }
}

const TYPE_ICON = { d: '🥣', w: '🍲', c: '🥫', l: '🍼' }

function ProductImage({ p }) {
  const [broken, setBroken] = useState(false)
  const src = p.variants.find((v) => v.image)?.image
  if (!src || broken) return <span className="c-prod-icon" aria-hidden="true">{TYPE_ICON[p.type]}</span>
  return <img className="c-prod-img" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
}

function ProductCard({ code }) {
  const p = findProduct(code)
  if (!p) return null
  return (
    <div className="c-prod">
      <div className="c-prod-head">
        <ProductImage p={p} />
        <div className="c-prod-title">
          <p className="c-prod-name">{p.name}</p>
          <p className="c-prod-meta">
            {p.code}・{speciesLabel(p.species)}・{TYPE_LABEL[p.type]}
            {p.kcal ? `・${p.kcal} kcal/kg` : ''}
          </p>
        </div>
        <span className={`c-prod-rx rx-${p.rx}`}>{rxLabel(p.rx)}</span>
      </div>
      {p.tags.length > 0 && (
        <div className="c-prod-tags">
          {p.tags.map((t) => <span key={t}>{t}</span>)}
        </div>
      )}
      <div className="c-prod-buy">
        {p.variants.map((v) =>
          v.soldOut ? (
            <span key={v.id} className="c-prod-size is-out">{v.pack} 已售完</span>
          ) : (
            <a key={v.id} className="c-prod-size" href={v.url || productUrl(v.id)} target="_blank" rel="noopener noreferrer">
              {v.pack}・NT${v.price.toLocaleString()} ↗
            </a>
          ),
        )}
      </div>
      {p.features.length > 0 && (
        <ul className="c-prod-feat">
          {p.features.slice(0, 2).map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}
      {p.rx === 1 && <p className="c-prod-note">官網標示：處方食品，須遵照獸醫師指示餵食。</p>}
      {p.rx === 2 && <p className="c-prod-note">官網未標示是否為處方食品，餵食前請先諮詢獸醫師。</p>}
      <p className="c-prod-src">
        商品名稱、成分與特色依 Royal Canin 台灣官網商品頁原文（{DATA_DATE}）。本 App 依寵物紀錄篩選，不代表 Royal Canin 或獸醫師之推薦或背書。
      </p>
    </div>
  )
}

// 份量計算：選了皇家商品就自動帶入熱量與營養資料
function productSummary(p) {
  const flags = [...p.flags].filter((f) => FLAG_LABEL[f]).map((f) => FLAG_LABEL[f]).join('、')
  return [
    `營養分析：${nutritionText(p)}`,
    `成分含：${flags}`,
    `功能：${p.tags.join('、') || '一般營養'}；${rxLabel(p.rx)}；適用：${p.stageText}`,
    p.ingredients && `成分表：${p.ingredients}`,
  ]
    .filter(Boolean)
    .join('\n')
}

// 照片縮小成 JPEG 再送出，避免太大
function fileToJpeg(file, max = 1280) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * s)
      c.height = Math.round(img.height * s)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      resolve(c.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('讀不到這張照片'))
    }
    img.src = url
  })
}

// ---------- 簡易 Markdown：### 標題、條列、**粗體**、緊急程度標籤 ----------
const URGENCY = { '🔴': 'red', '🟠': 'orange', '🟡': 'yellow', '🟢': 'green' }

function inline(s) {
  return s.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.length > 4 && p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p,
  )
}

function MdText({ text }) {
  const out = []
  let list = null
  const flush = () => {
    if (!list) return
    const Tag = list.ordered ? 'ol' : 'ul'
    out.push(<Tag key={`l${out.length}`}>{list.items}</Tag>)
    list = null
  }
  text.split('\n').forEach((raw, i) => {
    // AI 偶爾會輸出 <small> 之類的 HTML，一律拿掉只留文字
    const line = raw.replace(/<\/?[a-z][^>]*>/gi, '').trimEnd()
    if (/^※/.test(line.trim()) || (/不能取代獸醫/.test(line) && line.length < 60)) {
      flush()
      out.push(<p key={i} className="c-note">{line.trim().replace(/^※\s*/, '※ ')}</p>)
      return
    }
    const urg = line.match(/^\**緊急程度[:：]\s*(🔴|🟠|🟡|🟢)\s*(.+?)\**$/)
    if (urg) {
      flush()
      out.push(
        <p key={i} className={`c-urgency u-${URGENCY[urg[1]]}`}>
          <span aria-hidden="true">{urg[1]}</span>
          {urg[2]}
        </p>,
      )
      return
    }
    const h = line.match(/^#{1,4}\s+(.*)/)
    if (h) {
      flush()
      out.push(<p key={i} className="c-h">{inline(h[1])}</p>)
      return
    }
    const li = line.match(/^\s*(?:[-*•]|(\d+)[.)、])\s+(.*)/)
    if (li) {
      const ordered = Boolean(li[1])
      if (!list || list.ordered !== ordered) {
        flush()
        list = { ordered, items: [] }
      }
      list.items.push(<li key={i}>{inline(li[2])}</li>)
      return
    }
    flush()
    if (line.trim()) out.push(<p key={i}>{inline(line)}</p>)
  })
  flush()
  return out
}

function AssistantBody({ text }) {
  const { body, codes } = splitProducts(text)
  return (
    <>
      <MdText text={body} />
      {codes.length > 0 && (
        <div className="c-prods">
          {codes.map((c) => <ProductCard key={c} code={c} />)}
        </div>
      )}
    </>
  )
}

// ---------- 下方三個功能格 ----------
function FeatureTiles({ onFood, onPortion, onHealth, disabled }) {
  return (
    <nav className="c-tiles" aria-label="主要功能">
      <button type="button" className="c-tile t-coral" onClick={onFood} disabled={disabled}>
        <span className="c-tile-icon" aria-hidden="true">🥣</span>
        <span className="c-tile-title">飼料推薦</span>
      </button>
      <button type="button" className="c-tile t-yellow" onClick={onPortion} disabled={disabled}>
        <span className="c-tile-icon" aria-hidden="true">⚖️</span>
        <span className="c-tile-title">份量計算</span>
      </button>
      <button type="button" className="c-tile t-blue" onClick={onHealth} disabled={disabled}>
        <span className="c-tile-icon" aria-hidden="true">📊</span>
        <span className="c-tile-title">健康週報</span>
      </button>
    </nav>
  )
}

// ---------- 份量計算：輸入飼料資料 ----------
// 常見零食的約略熱量（每份），使用者可以再改成包裝上的數字
const SNACK_PRESETS = {
  cat: [
    { name: '肉泥（1 條 14 g）', kcal: 7 },
    { name: '凍乾（1 小塊）', kcal: 3 },
    { name: '貓餅乾（1 顆）', kcal: 1 },
    { name: '小魚乾（1 g）', kcal: 3.5 },
  ],
  dog: [
    { name: '雞肉條（1 條）', kcal: 15 },
    { name: '潔牙骨（小型犬 1 支）', kcal: 60 },
    { name: '凍乾（1 小塊）', kcal: 3 },
    { name: '狗餅乾（1 片）', kcal: 10 },
  ],
}

function PortionSheet({ pet, onSubmit, onClose }) {
  const [snackAvg] = useState(() => recentSnackAvg(pet))
  const [snacks, setSnacks] = useState([]) // { name, kcal, count }
  const addSnack = (s) =>
    setSnacks((list) => [...list, { name: s?.name ?? '', kcal: s ? String(s.kcal) : '', count: String(list.length ? 1 : Math.max(1, Math.round(snackAvg))) }])
  const setSnack = (i, patch) => setSnacks((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const snackKcal = snacks.reduce((n, s) => n + (Number(s.kcal) || 0) * (Number(s.count) || 0), 0)
  const [f, setF] = useState(() => ({
    food: '',
    code: '', // 選了皇家商品時，送出會附上官方餵食表
    ingredients: '',
    kcal: '',
    weight: String(latestWeight(pet) || ''),
    goal: '維持體重',
    activity: '普通',
    photos: [],
  }))
  const [err, setErr] = useState('')
  const set = (patch) => setF((p) => ({ ...p, ...patch }))

  // Esc 關閉；開著的時候背後的頁面不捲動
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const addPhotos = async (e) => {
    const files = [...(e.target.files || [])].slice(0, 3 - f.photos.length)
    e.target.value = ''
    try {
      const urls = await Promise.all(files.map((file) => fileToJpeg(file)))
      set({ photos: [...f.photos, ...urls] })
    } catch (er) {
      setErr(er.message)
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!f.food.trim() && !f.ingredients.trim() && f.photos.length === 0) {
      setErr('請至少填飼料名稱、成分，或上傳包裝照片')
      return
    }
    const lines = [
      '【份量計算】',
      `飼料：${f.food.trim() || '（看照片）'}`,
      f.ingredients.trim() && `成分 / 營養標示：${f.ingredients.trim()}`,
      f.kcal.trim() && `熱量：${f.kcal.trim()}`,
      `目前體重：${f.weight ? `${f.weight} kg` : '不確定'}`,
      `目標：${f.goal}`,
      `活動量：${f.activity}`,
      `一天餵 ${pet.meals} 餐`,
      ...snacks
        .filter((s) => s.name.trim())
        .map((s) => `零食：${s.name.trim()}，每份約 ${s.kcal || '?'} kcal × 每天 ${s.count || 1} 份`),
      snackKcal > 0 && `零食熱量合計：每天約 ${Math.round(snackKcal)} kcal`,
      snackAvg > 0 && `日常頁紀錄：近 7 天平均每天吃零食 ${snackAvg} 次`,
      f.photos.length > 0 && `（附上 ${f.photos.length} 張包裝照片）`,
    ].filter(Boolean)
    let hidden = ''
    const p = f.code && findProduct(f.code)
    if (p) {
      try {
        const table = await feedingText(p.code, Number(f.weight) || null)
        hidden = [
          p.feeding && `【官方餵食建議摘要】${p.code}：${p.feeding}`,
          table && `【官方餵食表】${p.code}（皇家官網，體重最接近的列）：\n${table}`,
        ]
          .filter(Boolean)
          .join('\n')
      } catch {
        // 餵食表載入失敗就只用公式計算
      }
    }
    onSubmit(lines.join('\n'), f.photos, hidden)
  }

  return (
    <Sheet label="份量計算" title="⚖️ 份量計算" onClose={onClose} className="c-modal">
      <form className="c-form" onSubmit={submit}>
        <p className="c-sheet-hint">輸入 {pet.name} 正在吃或想試的飼料和零食，AI 會分析成分、扣掉零食熱量，算出每餐份量。</p>
        <label className="c-field">
          <span>從皇家商品選擇（選填，會自動帶入熱量與成分）</span>
          <select
            value=""
            onChange={(e) => {
              const p = findProduct(e.target.value)
              if (!p) return
              set({
                code: p.code,
                food: `${p.code} ${speciesLabel(p.species)} ${p.name}（${TYPE_LABEL[p.type]}）`,
                kcal: p.kcal ? `${p.kcal} kcal/kg` : '',
                ingredients: productSummary(p),
              })
            }}
          >
            <option value="">— 選擇商品 —</option>
            {PRODUCTS.filter((p) => (p.species === pet.species || p.species === 'both') && p.type !== 'l').map((p) => (
              <option key={p.code} value={p.code}>
                {p.code} {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="c-field">
          <span>飼料名稱</span>
          <input value={f.food} onChange={(e) => set({ food: e.target.value, code: '' })} placeholder="例如：室內成貓乾糧" />
        </label>
        <label className="c-field">
          <span>成分 / 營養標示（選填）</span>
          <textarea
            rows={3}
            value={f.ingredients}
            onChange={(e) => set({ ingredients: e.target.value })}
            placeholder="可以直接貼上包裝背面的成分和保證分析值，或改上傳照片"
          />
        </label>
        <div className="c-field">
          <span>包裝照片（選填，最多 3 張）</span>
          <div className="c-photos">
            {f.photos.map((p, i) => (
              <button key={i} type="button" className="c-photo" onClick={() => set({ photos: f.photos.filter((_, j) => j !== i) })} aria-label="移除照片">
                <img src={p} alt="" />
                <span aria-hidden="true">×</span>
              </button>
            ))}
            {f.photos.length < 3 && (
              <label className="c-photo c-photo-add">
                ＋
                <input type="file" accept="image/*" multiple hidden onChange={addPhotos} />
              </label>
            )}
          </div>
        </div>
        <div className="c-field-row">
          <label className="c-field">
            <span>熱量（選填）</span>
            <input value={f.kcal} onChange={(e) => set({ kcal: e.target.value })} placeholder="3800 kcal/kg" />
          </label>
          <label className="c-field">
            <span>目前體重 kg</span>
            <input inputMode="decimal" value={f.weight} onChange={(e) => set({ weight: e.target.value.replace(/[^\d.]/g, '') })} placeholder="4.5" />
          </label>
        </div>
        <div className="c-field-row">
          <label className="c-field">
            <span>目標</span>
            <select value={f.goal} onChange={(e) => set({ goal: e.target.value })}>
              <option>維持體重</option>
              <option>減重</option>
              <option>增重</option>
            </select>
          </label>
          <label className="c-field">
            <span>活動量</span>
            <select value={f.activity} onChange={(e) => set({ activity: e.target.value })}>
              <option>低</option>
              <option>普通</option>
              <option>高</option>
            </select>
          </label>
        </div>
        <div className="c-field">
          <span>零食（選填，會從每日熱量扣掉）</span>
          {snackAvg > 0 && (
            <p className="c-snack-hint">
              📒 日常紀錄：{pet.name} 近 7 天平均每天吃 <b>{snackAvg}</b> 次零食
            </p>
          )}
          {snacks.map((s, i) => (
            <div key={i} className="c-snack-row">
              <input className="c-snack-name" value={s.name} onChange={(e) => setSnack(i, { name: e.target.value })} placeholder="零食名稱" aria-label="零食名稱" />
              <input
                className="c-snack-num"
                inputMode="decimal"
                value={s.kcal}
                onChange={(e) => setSnack(i, { kcal: e.target.value.replace(/[^\d.]/g, '') })}
                placeholder="kcal"
                aria-label="每份熱量 kcal"
              />
              <span>kcal ×</span>
              <input
                className="c-snack-num"
                inputMode="numeric"
                value={s.count}
                onChange={(e) => setSnack(i, { count: e.target.value.replace(/\D/g, '') })}
                aria-label="每天幾份"
              />
              <span>份/天</span>
              <button type="button" className="c-snack-del" onClick={() => setSnacks((l) => l.filter((_, j) => j !== i))} aria-label="移除這個零食">
                ×
              </button>
            </div>
          ))}
          <div className="c-snack-presets">
            {SNACK_PRESETS[pet.species].map((p) => (
              <button key={p.name} type="button" onClick={() => addSnack(p)}>
                ＋ {p.name}
              </button>
            ))}
            <button type="button" onClick={() => addSnack()}>
              ＋ 自填
            </button>
          </div>
          {snacks.length > 0 && (
            <p className="c-snack-total">
              零食每天約 <b>{Math.round(snackKcal)}</b> kcal・常見零食熱量為約略值，以包裝標示為準
            </p>
          )}
        </div>
        {err && <p className="c-sheet-err" role="alert">{err}</p>}
        <div className="c-sheet-actions">
          <button type="button" className="c-btn-ghost" onClick={onClose}>取消</button>
          <button type="submit" className="c-btn">開始計算</button>
        </div>
      </form>
    </Sheet>
  )
}

// ---------- 對話 ----------
function suggestionsFor(pet) {
  return pet.species === 'dog'
    ? [`${pet.name}的耳朵好紅還一直抓，是發生什麼問題？我該怎麼辦？`, `${pet.name}偷吃了一小塊巧克力怎麼辦？`, '怎麼把用藥加到行事曆提醒？']
    : [`${pet.name}早上吐了一次毛球，需要看醫生嗎？`, '貓咪一直舔毛舔到禿一塊怎麼辦？', '當月匯表在哪裡看？']
}

// 左上角選寵物：平常只顯示現在這隻，點開才列出全部，養再多隻也不會擠
function PetMenu({ pets, petIdx, onPick }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)

  // 點選單以外的地方或按 Esc 就收起來
  useEffect(() => {
    if (!open) return
    const onDown = (e) => !box.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const current = pets[petIdx] // 還沒選的時候是 undefined
  const name = <span className="c-pet-name">{current?.name ?? '請選擇寵物'}</span>
  if (pets.length < 2) return <p className="c-pet-now">{name}</p>
  return (
    <div className="c-pet-menu" ref={box} data-no-swipe>
      <button
        type="button"
        className={`c-pet-now ${current ? '' : 'is-empty'}`}
        aria-expanded={open}
        aria-label={current ? `正在諮詢 ${current.name}，切換寵物` : '請選擇寵物'}
        onClick={() => setOpen(!open)}
      >
        {name}
        <svg className="c-pet-arrow" viewBox="0 0 12 8" aria-hidden="true"><path d="M1.5 1.5L6 6l4.5-4.5" /></svg>
      </button>
      {open && (
        <ul className="c-pet-list" aria-label="切換諮詢的寵物">
          {pets.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                className={i === petIdx ? 'on' : ''}
                aria-current={i === petIdx ? 'true' : undefined}
                onClick={() => {
                  setOpen(false)
                  if (i !== petIdx) onPick(i)
                }}
              >
                <span className="c-pet-photo" aria-hidden="true">
                  {p.photo ? <img src={p.photo} alt="" /> : p.species === 'dog' ? '🐶' : '🐱'}
                </span>
                <span className="c-pet-name">{p.name}</span>
                {i === petIdx && <span className="c-pet-check" aria-hidden="true">✓</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ConsultChat({ pet, petIdx, onSwitchPet }) {
  const pets = usePets()
  const swipe = useSwipePet(petIdx, onSwitchPet)
  const [enterDir] = useState(consumeSwipeDir)
  // 對話存在 consultStore：離開這頁時回答會在背景繼續，回來就看得到
  const { messages, busy } = useChat(pet.id)
  const [input, setInput] = useState('')
  const [images, setImages] = useState([])
  const [focused, setFocused] = useState(false)
  const [portion, setPortion] = useState(false)
  const closePortion = useCallback(() => setPortion(false), [])
  const listRef = useRef(null)
  const inputRef = useRef(null)

  // 告訴 store 現在開著這隻的諮詢頁（回答完成就不用亮小紅點）
  useEffect(() => {
    setViewing(pet.id)
    return () => setViewing(null)
  }, [pet.id])

  // 有新內容時捲到最下面
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  const send = (text, imgs = [], hidden = '', meta = {}) => {
    if ((!text.trim() && imgs.length === 0) || busy) return
    setInput('')
    setImages([])
    sendMessage(pet.id, { text, images: imgs, hidden, meta, petContext: buildPetContext(pet) })
  }

  const pickImages = async (e) => {
    const files = [...(e.target.files || [])].slice(0, 4 - images.length)
    e.target.value = ''
    const urls = await Promise.all(files.map((f) => fileToJpeg(f).catch(() => null)))
    setImages((p) => [...p, ...urls.filter(Boolean)])
  }

  const clear = () => clearChat(pet.id)

  const foodRecommend = () => {
    const matched = matchFoods(pet, buildPetContext(pet), Number(latestWeight(pet)) || null)
    send(
      `【飼料推薦】請根據${pet.name}目前的身體狀況和紀錄，推薦適合的飼料。`,
      [],
      candidatesText(pet, matched),
    )
  }

  // 健康週報：App 先算分數與趨勢（卡片），AI 再解讀並給下一步
  const healthReport = () => {
    const s = healthStats(pet)
    if (s.recordedDays < MIN_DAYS) return window.alert(`${pet.name}近 4 週只有 ${s.recordedDays} 天的日常紀錄，記滿 ${MIN_DAYS} 天後才能產生健康週報。`)
    send(`【健康週報】幫我看看${pet.name}最近 4 週的狀況。`, [], healthStatsText(s), { kind: 'health', report: s })
  }

  // 看診小抄：整理成 SOAP 格式給獸醫師
  const soapNote = () => {
    send(`【看診小抄】請把${pet.name}的狀況整理成 SOAP，方便獸醫師判讀。`, [], healthStatsText(healthStats(pet)), { kind: 'soap' })
  }

  const [copied, setCopied] = useState('')
  const copyText = async (m) => {
    const plain = m.text.replace(/\*\*/g, '').replace(/^#{1,4}\s*/gm, '')
    try {
      await navigator.clipboard.writeText(`${pet.name} 看診小抄\n\n${plain}\n\n${DISCLAIMER}`)
      setCopied(m.id)
      setTimeout(() => setCopied(''), 2000)
    } catch {
      setCopied('')
    }
  }

  return (
    <div className={`consult ${enterDir ? `swipe-in-${enterDir}` : ''}`} {...swipe}>
      <div className="c-blobs" aria-hidden="true">
        <span className="blob b1" />
        <span className="blob b2" />
        <span className="blob b3" />
      </div>

      <header className="c-top">
        <PetMenu pets={pets} petIdx={petIdx} onPick={onSwitchPet} />
        {messages.length > 0 && (
          <button type="button" className="c-clear" onClick={clear}>
            <span aria-hidden="true">🗑️</span> 清除對話
          </button>
        )}
      </header>

      <div className="c-list" ref={listRef} aria-live="polite">
        <div className="c-row bot">
          <span className="c-avatar" aria-hidden="true">🐾</span>
          <div className="c-bubble">
            <p>嗨！我是毛孩小幫手。我已經看過 <b>{pet.name}</b> 的紀錄了，App 怎麼用、身體哪裡怪怪的，都可以問我，我會告訴你現在該怎麼做。</p>
          </div>
        </div>
        {messages.length === 0 && (
          <div className="c-suggest">
            {suggestionsFor(pet).map((s) => (
              <button key={s} type="button" onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}

        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="c-row me">
              <div className="c-bubble">
                {m.images?.length > 0 && (
                  <div className="c-imgs">
                    {m.images.map((src, i) => <img key={i} src={src} alt="附上的照片" />)}
                  </div>
                )}
                {!m.images?.length && m.imageCount > 0 && <p className="c-img-note">📷 {m.imageCount} 張照片</p>}
                {m.text && <p className="c-pre">{m.text}</p>}
              </div>
            </div>
          ) : (
            <div key={m.id} className="c-row bot">
              <span className="c-avatar" aria-hidden="true">🐾</span>
              <div className={`c-bubble ${m.error ? 'is-error' : ''} ${m.report ? 'is-wide' : ''}`}>
                {m.report && <HealthCard r={m.report} />}
                {m.pending && !m.text ? (
                  <p className="c-thinking" role="status">
                    小幫手思考中
                    <span className="c-typing" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  </p>
                ) : m.error ? (
                  <p>⚠️ {m.text}</p>
                ) : (
                  <>
                    <AssistantBody text={m.text} />
                    {!m.pending && !m.stopped && <Disclaimer />}
                  </>
                )}
                {!m.pending && !m.error && m.kind === 'health' && (
                  <div className="c-actions">
                    <button type="button" onClick={soapNote} disabled={busy}>
                      📋 產生看診小抄（SOAP）
                    </button>
                  </div>
                )}
                {!m.pending && !m.error && m.kind === 'soap' && (
                  <div className="c-actions">
                    <button type="button" onClick={() => copyText(m)}>
                      {copied === m.id ? '已複製 ✓' : '📋 複製小抄'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ),
        )}
      </div>

      <form
        className="c-composer"
        onSubmit={(e) => {
          e.preventDefault()
          send(input, images)
        }}
      >
        {images.length > 0 && (
          <div className="c-attach">
            {images.map((src, i) => (
              <button key={i} type="button" onClick={() => setImages((p) => p.filter((_, j) => j !== i))} aria-label="移除照片">
                <img src={src} alt="" />
                <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
        )}
        <div className="c-input-row">
          <label className="c-icon-btn" aria-label="附上照片" title="附上照片">
            📷
            <input type="file" accept="image/*" multiple hidden onChange={pickImages} disabled={images.length >= 4} />
          </label>
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send(input, images)
              }
            }}
            placeholder={`問問 ${pet.name} 的狀況…`}
            aria-label="輸入問題"
          />
          <VoiceButton
            title="用說的提問"
            parse={(t) => ({ fields: t.trim() ? [{ label: '問題', value: t.trim() }] : [], patch: { text: t.trim() } })}
            onApply={({ text }) => {
              setInput((p) => (p ? `${p} ${text}` : text))
              inputRef.current?.focus()
            }}
          />
          {busy ? (
            <button type="button" className="c-send is-stop" onClick={() => stopReply(pet.id)} aria-label="停止回答">
              ■
            </button>
          ) : (
            <button type="submit" className="c-send" disabled={!input.trim() && images.length === 0} aria-label="送出">
              ➤
            </button>
          )}
        </div>
      </form>

      {/* 打字中、AI 回答中都先收起來，讓對話有更多空間 */}
      {!focused && !busy && <FeatureTiles onFood={foodRecommend} onPortion={() => setPortion(true)} onHealth={healthReport} disabled={busy} />}

      {portion && (
        <PortionSheet
          pet={pet}
          onClose={closePortion}
          onSubmit={(text, photos, hidden) => {
            setPortion(false)
            send(text, photos, hidden)
          }}
        />
      )}
    </div>
  )
}

// 還沒選寵物：先不能提問，選好才進到那隻的對話
function PickFirst({ pets, onPick }) {
  return (
    <div className="consult">
      <div className="c-blobs" aria-hidden="true">
        <span className="blob b1" />
        <span className="blob b2" />
        <span className="blob b3" />
      </div>
      <header className="c-top">
        <PetMenu pets={pets} petIdx={-1} onPick={onPick} />
      </header>
      <div className="c-list">
        <div className="c-row bot">
          <span className="c-avatar" aria-hidden="true">🐾</span>
          <div className="c-bubble">
            <p>嗨！我是毛孩小幫手。請先從左上角選擇寵物，我會看過牠的紀錄再回答你。</p>
          </div>
        </div>
      </div>
      <div className="c-composer">
        <div className="c-input-row">
          <textarea rows={1} disabled placeholder="選好寵物就可以開始問囉" aria-label="輸入問題" />
          <button type="button" className="c-send" disabled aria-label="送出">➤</button>
        </div>
      </div>
      <FeatureTiles disabled />
    </div>
  )
}

let picked = false // 這次打開 App 後選過寵物了嗎：切到別頁再回來不用重選，重開 App 才會再問

export default function Consult() {
  const pets = usePets()
  const [petIdx, setPetIdx] = useCurrentPet()
  const [ready, setReady] = useState(picked)
  const pet = pets[petIdx]
  if (!ready && pets.length > 1) {
    const onPick = (i) => {
      picked = true
      setPetIdx(i)
      setReady(true)
    }
    return <PickFirst pets={pets} onPick={onPick} />
  }
  // 換寵物時整個對話換成那隻的（各自保存）
  return <ConsultChat key={pet.id} pet={pet} petIdx={petIdx} onSwitchPet={setPetIdx} />
}
