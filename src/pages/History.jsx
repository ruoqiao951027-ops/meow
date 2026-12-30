import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { historyKey, useCurrentPet, usePets } from '../petStore.js'
import { seedList, spayOf } from '../petSeed.js'
import { ageShort } from '../petContext.js'
import { DOG } from './historyDogData.js'
import { VoiceButton } from '../VoiceInput.jsx'
import Disclaimer from '../Disclaimer.jsx'
import { consumeSwipeDir, useSwipePet } from '../useSwipePet.js'
import { parseDisease, parseInjury, parseMed, parseOther, parseVaccine, parseVisit } from '../voiceParse.js'
import './History.css'

const PetContext = createContext(null)
const usePet = () => useContext(PetContext)
const sk = historyKey
const VACCINE_TYPES = {
  cat: ['狂犬病', '三合一', '五合一', '其他'],
  dog: ['狂犬病', '八合一', '十合一', '犬舍咳', '其他'],
}
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
const ICONS = ['💉', '🩺', '💊', '✨', '🩹', '🛁', '✂️', '📌']

const pad = (n) => String(n).padStart(2, '0')
const keyOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`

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
function loadData(pet) {
  const seededKey = sk(pet, 'meow-history-seeded')
  let data = null
  let seeded = []
  try {
    data = JSON.parse(localStorage.getItem(sk(pet, 'meow-history')))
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
  return data
}


// ---------- 定期體檢 & 疫苗（假資料） ----------


// ---------- 看診記錄（假資料：有問題才去，可能連續回診） ----------

const AI_PENDING = ['AI 正在判讀上傳的資料，完成後會顯示建議。']

// 存在 localStorage 的清單，第一次使用假資料
function useStoredList(key, seed) {
  const [list, setList] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? seed
    } catch {
      return seed
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(list))
    } catch {
      /* 照片太大存不下時忽略 */
    }
  }, [key, list])
  return [list, setList]
}

const toDot = (iso) => iso.replaceAll('-', '.')
const byDateDesc = (a, b) => b.date.localeCompare(a.date)

// 照片欄：有照片顯示照片，沒有就是灰色框
function Photo({ src, label }) {
  return src ? (
    <img className="h-report-photo" src={src} alt={label} />
  ) : (
    <div className="h-report-photo" role="img" aria-label={`${label}（尚未上傳）`}>{label}</div>
  )
}

function PhotoPicker({ value, onChange, label }) {
  const onFile = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const r = new FileReader()
    r.onload = () => onChange(r.result)
    r.readAsDataURL(file)
  }
  return (
    <label className="h-photo-pick">
      {value ? <img src={value} alt="" /> : <span>＋<br />{label}</span>}
      <input type="file" accept="image/*" onChange={onFile} hidden />
    </label>
  )
}

function AddToggle({ label, open, onOpen }) {
  if (open) return null
  return (
    <button type="button" className="h-add small h-add-block" onClick={onOpen}>
      ＋ {label}
    </button>
  )
}

function FormActions({ onCancel }) {
  return (
    <div className="h-form-actions">
      <button type="button" className="h-btn-ghost" onClick={onCancel}>取消</button>
      <button type="submit" className="h-btn">儲存</button>
    </div>
  )
}

// 表單最上方的「用說的填寫」：解析出的欄位直接合併進表單
function FormVoice({ title, examples, parse, onApply }) {
  return (
    <div className="h-voice-row">
      <span>用說的填寫</span>
      <VoiceButton title={title} examples={examples} parse={parse} onApply={onApply} />
    </div>
  )
}

function AiBox({ items, title = '✦ AI 判讀建議' }) {
  return (
    <div className="h-ai">
      <p className="h-ai-tag">{title}</p>
      <ul>{items.map((t) => <li key={t}>{t}</li>)}</ul>
    </div>
  )
}

function CheckupVaccine() {
  const pet = usePet()
  const [checkups, setCheckups] = useStoredList(sk(pet, 'meow-checkups'), seedList(pet, 'checkups'))
  const [vaccines, setVaccines] = useStoredList(sk(pet, 'meow-vaccines-v2'), seedList(pet, 'vaccines'))
  const vaccineTypes = VACCINE_TYPES[pet.species]
  const [ckForm, setCkForm] = useState(null)
  const [vxForm, setVxForm] = useState(null)

  const saveCheckup = (e) => {
    e.preventDefault()
    if (!ckForm.date || !ckForm.hospital.trim()) return
    setCheckups((l) => [{ ...ckForm, date: toDot(ckForm.date), ai: AI_PENDING }, ...l].sort(byDateDesc))
    setCkForm(null)
  }
  const saveVaccine = (e) => {
    e.preventDefault()
    if (!vxForm.date || !vxForm.place.trim()) return
    const name = vxForm.name === '其他' ? vxForm.custom.trim() || '其他' : vxForm.name
    const entry = { date: toDot(vxForm.date), name, place: vxForm.place.trim(), note: vxForm.note.trim() }
    setVaccines((l) => [entry, ...l].sort(byDateDesc))
    setVxForm(null)
  }

  return (
    <>
      <h3 className="h-sub">年度體檢</h3>
      <AddToggle label="新增體檢紀錄" open={ckForm} onOpen={() => setCkForm({ date: '', hospital: '', photo: null })} />
      {ckForm && (
        <form className="h-form h-card-form" onSubmit={saveCheckup}>
          <div className="h-form-row">
            <input type="date" value={ckForm.date} onChange={(e) => setCkForm({ ...ckForm, date: e.target.value })} aria-label="體檢日期" required />
            <input value={ckForm.hospital} onChange={(e) => setCkForm({ ...ckForm, hospital: e.target.value })} placeholder="寵物醫院" aria-label="寵物醫院" required />
          </div>
          <div className="h-form-row">
            <PhotoPicker value={ckForm.photo} onChange={(p) => setCkForm({ ...ckForm, photo: p })} label="上傳報告" />
            <p className="h-form-hint">上傳體檢報告照片後，AI 會自動判讀並給出建議。</p>
          </div>
          <FormActions onCancel={() => setCkForm(null)} />
        </form>
      )}
      {checkups.map((c) => (
        <div key={c.date + c.hospital} className="h-checkup">
          <div className="h-checkup-head">
            <span className="h-checkup-date">{c.date}</span>
            <span className="h-checkup-place">{c.hospital}</span>
          </div>
          <div className="h-checkup-body">
            <Photo src={c.photo} label="報告照片" />
            <AiBox items={c.ai} />
          </div>
        </div>
      ))}
      <Disclaimer />

      <hr className="h-dash" />

      <h3 className="h-sub">疫苗接種</h3>
      <AddToggle label="新增接種紀錄" open={vxForm} onOpen={() => setVxForm({ date: '', name: '狂犬病', custom: '', place: '', note: '' })} />
      {vxForm && (
        <form className="h-form h-card-form" onSubmit={saveVaccine}>
          <FormVoice
            title="用說的新增接種紀錄"
            examples={
              pet.species === 'dog'
                ? ['昨天在汪汪町動物醫院打十合一，打完有點沒精神', '9月13號打狂犬病疫苗，地點好鄰居動物醫院']
                : ['昨天在毛孩森林動物醫院打五合一，回家睡了一整天', '9月13號打狂犬病疫苗，地點小貓掌動物醫院']
            }
            parse={(t) => parseVaccine(t, vaccineTypes)}
            onApply={(p) => setVxForm((f) => ({ ...f, ...p }))}
          />
          <div className="h-form-row">
            <input type="date" value={vxForm.date} onChange={(e) => setVxForm({ ...vxForm, date: e.target.value })} aria-label="接種日期" required />
            <select value={vxForm.name} onChange={(e) => setVxForm({ ...vxForm, name: e.target.value })} aria-label="疫苗種類">
              {vaccineTypes.map((n) => <option key={n}>{n}</option>)}
            </select>
          </div>
          {vxForm.name === '其他' && (
            <input
              value={vxForm.custom}
              onChange={(e) => setVxForm({ ...vxForm, custom: e.target.value })}
              placeholder="輸入疫苗名稱，例如：貓白血病疫苗"
              aria-label="疫苗名稱"
              required
              autoFocus
            />
          )}
          <input value={vxForm.place} onChange={(e) => setVxForm({ ...vxForm, place: e.target.value })} placeholder="接種地點" aria-label="接種地點" required />
          <input value={vxForm.note} onChange={(e) => setVxForm({ ...vxForm, note: e.target.value })} placeholder="備註（選填）" aria-label="備註" />
          <FormActions onCancel={() => setVxForm(null)} />
        </form>
      )}
      <ul className="h-vax">
        {vaccines.map((v, i) => (
          <li key={v.date + v.name + i}>
            <span className="h-vax-date">{v.date}</span>
            <span className={`h-vax-name ${v.name === '狂犬病' ? 'rabies' : 'combo'}`}>{v.name}</span>
            <span className="h-vax-place">{v.place}</span>
            {v.note && <span className="h-vax-note">※ {v.note}</span>}
          </li>
        ))}
      </ul>
    </>
  )
}

function Visits() {
  const pet = usePet()
  const [visits, setVisits] = useStoredList(sk(pet, 'meow-visits'), seedList(pet, 'visits'))
  const [form, setForm] = useState(null)

  const save = (e) => {
    e.preventDefault()
    if (!form.date || !form.hospital.trim() || !form.reason.trim()) return
    const reminders = form.reminders
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text) => ({ icon: '📌', text }))
    setVisits((l) =>
      [{ date: toDot(form.date), hospital: form.hospital.trim(), reason: form.reason.trim(), photo: form.photo, reminders, ai: AI_PENDING }, ...l].sort(byDateDesc),
    )
    setForm(null)
  }

  return (
    <>
      <AddToggle label="新增看診紀錄" open={form} onOpen={() => setForm({ date: '', hospital: '', reason: '', photo: null, reminders: '' })} />
      {form && (
        <form className="h-form h-card-form" onSubmit={save}>
          <FormVoice
            title="用說的新增看診紀錄"
            examples={[
              '今天在好鄰居動物醫院看診，一直抓耳朵，耳朵藥水一天兩次，這週不要洗澡',
              '前天去毛孩森林動物醫院回診，止吐藥每天一次，三天後回診',
            ]}
            parse={parseVisit}
            onApply={(p) => setForm((f) => ({ ...f, ...p }))}
          />
          <div className="h-form-row">
            <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="看診日期" required />
            <input value={form.hospital} onChange={(e) => setForm({ ...form, hospital: e.target.value })} placeholder="寵物醫院" aria-label="寵物醫院" required />
          </div>
          <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="看診原因，例如：嘔吐、回診" aria-label="看診原因" required />
          <div className="h-form-row">
            <PhotoPicker value={form.photo} onChange={(p) => setForm({ ...form, photo: p })} label="看診單" />
            <textarea
              rows={3}
              value={form.reminders}
              onChange={(e) => setForm({ ...form, reminders: e.target.value })}
              placeholder={'服藥、上藥或活動提醒\n一行一項'}
              aria-label="提醒事項"
            />
          </div>
          <FormActions onCancel={() => setForm(null)} />
        </form>
      )}
      {visits.map((v) => (
        <div key={v.date + v.reason} className="h-checkup">
          <div className="h-checkup-head">
            <span className="h-checkup-date">{v.date}</span>
            <span className="h-checkup-place">{v.hospital}</span>
          </div>
          <p className="h-visit-reason">
            {v.reason}
            {v.followUp && <span className="h-visit-tag">{v.followUp === 1 ? '初診' : `第 ${v.followUp} 次回診`}</span>}
          </p>
          <div className="h-checkup-body">
            <Photo src={v.photo} label="看診單" />
            <div className="h-visit-side">
              {v.reminders.length > 0 && (
                <ul className="h-reminders">
                  {v.reminders.map((r) => (
                    <li key={r.text}><span aria-hidden="true">{r.icon}</span>{r.text}</li>
                  ))}
                </ul>
              )}
              <AiBox items={v.ai} title="✦ AI 綜合建議" />
            </div>
          </div>
        </div>
      ))}
      <Disclaimer />
    </>
  )
}

// ---------- 疾病史 & 用藥（假資料，飼主口吻） ----------

const EVERY = ['每天', '每週', '每月']
// kind：fixed 固定用藥 / short 短期治療用藥；remind 是否已加入行事曆提醒

const freqText = (m) => `${m.every} ${m.times} 次${m.days ? `，共 ${m.days} 天` : ''}`

// 從今天開始產生行事曆提醒；固定用藥沒有療程天數，先排一段時間
function reminderEvents(med) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const at = (d) => ({
    key: keyOf(d.getFullYear(), d.getMonth(), d.getDate()),
    ev: { time: med.time, icon: '💊', title: `${med.name}（${med.every} ${med.times} 次）` },
  })
  const out = []
  const days = Number(med.days) || 0
  if (med.every === '每天') {
    for (let i = 0; i < (days || 30); i++) out.push(at(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)))
  } else if (med.every === '每週') {
    const n = days ? Math.ceil(days / 7) : 8
    for (let i = 0; i < n; i++) out.push(at(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i * 7)))
  } else {
    const n = days ? Math.max(1, Math.ceil(days / 30)) : 6
    for (let i = 0; i < n; i++) out.push(at(new Date(start.getFullYear(), start.getMonth() + i, start.getDate())))
  }
  return out
}

function ReminderToggle({ on, onChange, disabled }) {
  return (
    <span className="h-remind">
      <span className="h-remind-label">提醒</span>
      <span className="h-yn" role="radiogroup" aria-label="設置提醒">
        <button type="button" role="radio" aria-checked={on} className={on ? 'on' : ''} onClick={() => onChange(true)} disabled={disabled}>Yes</button>
        <button type="button" role="radio" aria-checked={!on} className={on ? '' : 'on'} onClick={() => onChange(false)} disabled={disabled}>No</button>
      </span>
    </span>
  )
}

function MedicalHistory({ onAddReminders, onRemoveReminders }) {
  const pet = usePet()
  const [diseases, setDiseases] = useStoredList(sk(pet, 'meow-diseases'), seedList(pet, 'diseases'))
  const [meds, setMeds] = useStoredList(sk(pet, 'meow-meds'), seedList(pet, 'meds'))
  const [dForm, setDForm] = useState(null)
  const [mForm, setMForm] = useState(null)
  const [toast, setToast] = useState('')

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2500)
    return () => clearTimeout(t)
  }, [toast])

  const setRemind = (med, on) => {
    if (on === med.remind) return
    if (on) {
      const evs = reminderEvents(med)
      onAddReminders(med.id, evs)
      setToast(`已在「紀錄」月曆加入 ${evs.length} 筆「${med.name}」提醒`)
    } else {
      onRemoveReminders(med.id)
      setToast(`已移除「${med.name}」的提醒`)
    }
    setMeds((l) => l.map((x) => (x.id === med.id ? { ...x, remind: on } : x)))
  }

  const saveDisease = (e) => {
    e.preventDefault()
    if (!dForm.name.trim()) return
    const entry = { ...dForm, name: dForm.name.trim(), date: dForm.date ? toDot(dForm.date) : '', place: dForm.place.trim(), desc: dForm.desc.trim(), impact: dForm.impact.trim() }
    setDiseases((l) => [...l, entry])
    setDForm(null)
  }

  const saveMed = (e) => {
    e.preventDefault()
    if (!mForm.name.trim()) return
    const med = { ...mForm, id: `m${Date.now()}`, name: mForm.name.trim(), note: mForm.note.trim(), times: Number(mForm.times) || 1, remind: false }
    setMeds((l) => [...l, med])
    if (mForm.remind) setRemind(med, true)
    setMForm(null)
  }

  const sortedDiseases = [...diseases].sort((a, b) => (b.date || '9').localeCompare(a.date || '9'))

  const medGroup = (kind, label) => {
    const items = meds.filter((m) => m.kind === kind)
    return (
      <div className="h-group">
        <h4 className="h-sub-sm">{label}</h4>
        {items.length === 0 && <p className="h-ph h-small">暫無</p>}
        {items.map((m) => (
          <div key={m.id} className={`h-med ${m.ended ? 'ended' : ''}`}>
            <div className="h-med-head">
              <span className="h-med-name">
                {m.name}
                {m.ended && <span className="h-med-ended">已用完</span>}
              </span>
              <ReminderToggle on={m.remind} onChange={(on) => setRemind(m, on)} disabled={m.ended} />
            </div>
            <p className="h-med-freq">{freqText(m)}{m.time && ` · ${m.time}`}</p>
            {m.note && <p className="h-med-note">{m.note}</p>}
          </div>
        ))}
      </div>
    )
  }

  return (
    <>
      <h3 className="h-sub">疾病史</h3>
      <AddToggle label="新增疾病紀錄" open={dForm} onOpen={() => setDForm({ name: '', date: '', place: '', desc: '', impact: '' })} />
      {dForm && (
        <form className="h-form h-card-form" onSubmit={saveDisease}>
          <FormVoice
            title="用說的新增疾病紀錄"
            examples={[
              '11月3號在好鄰居動物醫院看感冒，打了一針還開了藥，之後要注意保暖',
              '皮膚過敏，換季就一直抓，換了低敏飼料，以後散步回來要擦腳',
            ]}
            parse={parseDisease}
            onApply={(p) => setDForm((f) => ({ ...f, ...p }))}
          />
          <input value={dForm.name} onChange={(e) => setDForm({ ...dForm, name: e.target.value })} placeholder="生什麼病？例如：感冒、過敏" aria-label="病名" required />
          <div className="h-form-row">
            <input type="date" value={dForm.date} onChange={(e) => setDForm({ ...dForm, date: e.target.value })} aria-label="日期（選填）" />
            <input value={dForm.place} onChange={(e) => setDForm({ ...dForm, place: e.target.value })} placeholder="地點（選填）" aria-label="地點" />
          </div>
          <textarea rows={2} value={dForm.desc} onChange={(e) => setDForm({ ...dForm, desc: e.target.value })} placeholder="怎麼處理的？" aria-label="處理經過" />
          <textarea rows={2} value={dForm.impact} onChange={(e) => setDForm({ ...dForm, impact: e.target.value })} placeholder="之後要注意的地方" aria-label="之後要注意" />
          <FormActions onCancel={() => setDForm(null)} />
        </form>
      )}
      {sortedDiseases.map((d) => (
        <div key={d.name + d.date} className="h-checkup">
          <div className="h-checkup-head">
            <span className="h-injury-title">{d.name}</span>
          </div>
          {(d.date || d.place) && (
            <p className="h-injury-meta">
              <span className="h-checkup-date">{d.date}</span>
              <span className="h-checkup-place">{d.place}</span>
            </p>
          )}
          <dl className="h-injury-dl">
            {d.desc && (<><dt>處理方式</dt><dd>{d.desc}</dd></>)}
            {d.impact && (<><dt>之後要注意</dt><dd>{d.impact}</dd></>)}
          </dl>
        </div>
      ))}

      <hr className="h-dash" />

      <h3 className="h-sub">用藥</h3>
      <AddToggle
        label="新增用藥"
        open={mForm}
        onOpen={() => setMForm({ kind: 'fixed', name: '', every: '每天', times: 1, days: '', time: '09:00', note: '', remind: false })}
      />
      {mForm && (
        <form className="h-form h-card-form" onSubmit={saveMed}>
          <FormVoice
            title="用說的新增用藥"
            examples={[
              '止癢藥一天兩次，吃七天，早上九點，要提醒',
              '每個月一次心絲蟲預防藥，晚上八點，記得拌在罐頭裡',
            ]}
            parse={parseMed}
            onApply={(p) => setMForm((f) => ({ ...f, ...p }))}
          />
          <div className="h-form-row">
            <select value={mForm.kind} onChange={(e) => setMForm({ ...mForm, kind: e.target.value })} aria-label="用藥類型">
              <option value="fixed">固定用藥</option>
              <option value="short">短期治療</option>
            </select>
            <input value={mForm.name} onChange={(e) => setMForm({ ...mForm, name: e.target.value })} placeholder="什麼藥？" aria-label="藥名" required />
          </div>
          <div className="h-form-row h-freq-row">
            <select value={mForm.every} onChange={(e) => setMForm({ ...mForm, every: e.target.value })} aria-label="頻率">
              {EVERY.map((x) => <option key={x}>{x}</option>)}
            </select>
            <input type="number" min="1" value={mForm.times} onChange={(e) => setMForm({ ...mForm, times: e.target.value })} aria-label="次數" />
            <span>次</span>
            <input type="number" min="1" value={mForm.days} onChange={(e) => setMForm({ ...mForm, days: e.target.value })} placeholder="共幾天" aria-label="用藥天數（選填）" />
            <span>天</span>
          </div>
          <div className="h-form-row">
            <input type="time" value={mForm.time} onChange={(e) => setMForm({ ...mForm, time: e.target.value })} aria-label="提醒時間" />
            <input value={mForm.note} onChange={(e) => setMForm({ ...mForm, note: e.target.value })} placeholder="備註（選填）" aria-label="備註" />
          </div>
          <div className="h-form-row h-center">
            <ReminderToggle on={mForm.remind} onChange={(on) => setMForm({ ...mForm, remind: on })} />
            <span className="h-form-hint">選擇 Yes 則自動加入行事曆</span>
          </div>
          <FormActions onCancel={() => setMForm(null)} />
        </form>
      )}
      {medGroup('fixed', '固定用藥')}
      {medGroup('short', '短期治療用藥')}

      {toast && <p className="h-toast" role="status">{toast}</p>}
    </>
  )
}

const SECTIONS = [
  {
    title: '疾病史 & 用藥',
    tone: 'pink',
    body: (ctx) => <MedicalHistory {...ctx} />,
  },
  {
    title: '傷病史 & 手術史',
    tone: 'yellow',
    body: <InjurySurgery />,
  },
  { title: '定期體檢 & 疫苗接種紀錄', tone: 'pink', body: <CheckupVaccine /> },
  { title: '看診記錄', tone: 'yellow', body: <Visits /> },
  {
    title: '生育、結紮與其他',
    tone: 'pink',
    body: <Reproduction />,
  },
]

// ---------- 生育、結紮（假資料） ----------

function YesNoPick({ yes }) {
  return (
    <span className="h-yn">
      <span className={yes ? 'on' : ''}>Yes</span>
      <span className={yes ? '' : 'on'}>No</span>
    </span>
  )
}

function Reproduction() {
  const pet = usePet()
  const births = seedList(pet, 'births')
  const spay = spayOf(pet)
  return (
    <>
      <p className="h-field"><span className="h-field-label">生育：</span><YesNoPick yes={births.length > 0} /></p>
      {births.map((b, i) => (
        <div key={b.date} className="h-checkup">
          <div className="h-checkup-head">
            <span className="h-checkup-date">第{['一', '二', '三'][i]}胎{'　'}{b.date}</span>
            <span className="h-checkup-place">{b.hospital}</span>
          </div>
          <p className="h-kittens">
            <span aria-hidden="true">{'🐾'.repeat(b.kittens)}</span>
            共 <b>{b.kittens}</b> 隻
          </p>
          <p className="h-note">{b.note}</p>
        </div>
      ))}

      <p className="h-field h-gap"><span className="h-field-label">結紮：</span><YesNoPick yes={Boolean(spay)} /></p>
      {spay?.date && (
        <div className="h-checkup">
          <div className="h-checkup-head">
            <span className="h-checkup-date">{spay.date}</span>
            <span className="h-checkup-place">{spay.hospital}</span>
          </div>
          <p className="h-note">{spay.note}</p>
        </div>
      )}

      <p className="h-field h-gap"><span className="h-field-label">其他：</span></p>
      <Others />
    </>
  )
}

// 不屬於體檢、疫苗、看診、生育結紮的其他狀況（飼主口吻）

function Others() {
  const pet = usePet()
  const [list, setList] = useStoredList(sk(pet, 'meow-others'), seedList(pet, 'others'))
  const [form, setForm] = useState(null)

  const save = (e) => {
    e.preventDefault()
    if (!form.text.trim()) return
    setList((l) => [...l, { label: form.label.trim() || '其他', text: form.text.trim() }])
    setForm(null)
  }

  return (
    <>
      <ul className="h-others">
        {list.map((o, i) => (
          <li key={o.label + i}>
            <span className="h-other-label">{o.label}</span>
            <span>{o.text}</span>
          </li>
        ))}
      </ul>
      <AddToggle label="新增其他紀錄" open={form} onOpen={() => setForm({ label: '', text: '' })} />
      {form && (
        <form className="h-form h-card-form" onSubmit={save}>
          <FormVoice
            title="用說的新增其他紀錄"
            examples={['很怕吸塵器的聲音，一開就躲起來', '有保寵物保險，每年三月要續保']}
            parse={parseOther}
            onApply={(p) => setForm((f) => ({ ...f, ...p }))}
          />
          <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="標籤，例如：晶片、個性、習慣" aria-label="標籤" />
          <textarea rows={2} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder="想記下來的事…" aria-label="內容" required />
          <FormActions onCancel={() => setForm(null)} />
        </form>
      )}
    </>
  )
}

// ---------- 傷病史 & 手術史（假資料；先天狀況沒有日期就不記） ----------
// type：傷病（含先天）/ 手術；congenital 為先天，不另外標註

function InjuryCard({ x }) {
  return (
    <div className="h-checkup">
      <div className="h-checkup-head">
        <span className="h-injury-title">
          {x.title}
          {!x.congenital && <span className={`h-injury-type t-${x.type}`}>{x.type}</span>}
        </span>
      </div>
      {(x.date || x.hospital) && (
        <p className="h-injury-meta">
          <span className="h-checkup-date">{x.date}</span>
          <span className="h-checkup-place">{x.hospital}</span>
        </p>
      )}
      <dl className="h-injury-dl">
        <dt>簡述</dt>
        <dd>{x.desc}</dd>
        {x.impact && (
          <>
            <dt>之後要注意</dt>
            <dd>{x.impact}</dd>
          </>
        )}
      </dl>
      <AiBox items={x.advice} title="✦ 綜合建議" />
    </div>
  )
}

function InjurySurgery() {
  const pet = usePet()
  const [list, setList] = useStoredList(sk(pet, 'meow-injuries'), seedList(pet, 'injuries'))
  const [form, setForm] = useState(null)

  const save = (e) => {
    e.preventDefault()
    if (!form.title.trim() || !form.desc.trim()) return
    const entry = {
      type: form.type,
      title: form.title.trim(),
      date: form.date ? toDot(form.date) : '',
      hospital: form.hospital.trim(),
      desc: form.desc.trim(),
      impact: form.impact.trim(),
      advice: AI_PENDING,
    }
    setList((l) => [...l, entry])
    setForm(null)
  }

  // 傷病一組、手術一組；組內有日期的依新到舊，沒日期（先天）放最前面
  const sortGroup = (arr) => [...arr].sort((a, b) => (b.date || '9').localeCompare(a.date || '9'))
  const groups = [
    { name: '傷病', items: sortGroup(list.filter((x) => x.type !== '手術')) },
    { name: '手術', items: sortGroup(list.filter((x) => x.type === '手術')) },
  ]

  return (
    <>
      <AddToggle
        label="新增傷病 / 手術紀錄"
        open={form}
        onOpen={() => setForm({ type: '傷病', title: '', date: '', hospital: '', desc: '', impact: '' })}
      />
      {form && (
        <form className="h-form h-card-form" onSubmit={save}>
          <FormVoice
            title="用說的新增傷病 / 手術紀錄"
            examples={[
              '昨天在公園右前腳割傷，去汪汪町動物醫院縫了兩針，之後要記得戴頭套',
              '上個月5號在好鄰居動物醫院洗牙，順便拔了一顆牙，以後要每天刷牙',
            ]}
            parse={parseInjury}
            onApply={(p) => setForm((f) => ({ ...f, ...p }))}
          />
          <div className="h-form-row">
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} aria-label="類型">
              <option>傷病</option>
              <option>手術</option>
            </select>
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="名稱，例如：腳擦傷" aria-label="名稱" required />
          </div>
          <div className="h-form-row">
            <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="日期（選填）" />
            <input value={form.hospital} onChange={(e) => setForm({ ...form, hospital: e.target.value })} placeholder="醫院（選填）" aria-label="醫院" />
          </div>
          <textarea rows={2} value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} placeholder="發生什麼事了？" aria-label="簡述" required />
          <textarea rows={2} value={form.impact} onChange={(e) => setForm({ ...form, impact: e.target.value })} placeholder="之後要注意的地方（選填）" aria-label="之後要注意" />
          <FormActions onCancel={() => setForm(null)} />
        </form>
      )}
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <div key={g.name} className="h-group">
              <h3 className="h-sub">{g.name}</h3>
              {g.items.map((x) => <InjuryCard key={x.title + x.date} x={x} />)}
            </div>
          ),
      )}
      {list.some((x) => x.advice?.length) && <Disclaimer />}
    </>
  )
}

// 拉頁打開／收起時的捲動：標題停在離畫面頂端 SCROLL_GAP 的位置
const SCROLL_GAP = 80
const OPEN_SCROLL_MS = 900
const CLOSE_MS = 850 // 要和 History.css 的 .h-acc-panel 收合時間一樣
// 和 CSS 的 cubic-bezier(.65, 0, .35, 1) 是同一條曲線，捲動才能和收合同步
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const maxScroll = () => document.documentElement.scrollHeight - window.innerHeight
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

// 用 ease 曲線把頁面捲到 getTarget() 的位置；目標每一格都重算。回傳停止函式
function animateScroll(getTarget, ms) {
  if (reduceMotion()) {
    const t = setTimeout(() => window.scrollTo(0, getTarget()), ms)
    return () => clearTimeout(t)
  }
  const from = window.scrollY
  const start = performance.now()
  let raf = 0
  let done = false
  const stop = () => {
    if (done) return
    done = true
    cancelAnimationFrame(raf)
    window.removeEventListener('touchstart', stop)
    window.removeEventListener('wheel', stop)
  }
  const step = (now) => {
    const p = Math.min(1, (now - start) / ms)
    window.scrollTo(0, from + (getTarget() - from) * ease(p))
    if (p < 1) raf = requestAnimationFrame(step)
    else stop()
  }
  raf = requestAnimationFrame(step)
  // 使用者自己滑動就停下來，不跟手指搶
  window.addEventListener('touchstart', stop, { passive: true })
  window.addEventListener('wheel', stop, { passive: true })
  return stop
}

function Accordion({ title, tone, children }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const innerRef = useRef(null)
  const scrolling = useRef(null) // 進行中的捲動（可以停掉）
  useEffect(() => () => scrolling.current?.(), [])

  const toggle = () => {
    const el = ref.current
    scrolling.current?.()
    if (!open) {
      // 打開：一邊展開，一邊把標題捲上去（頁面越撐越長，目標每一格重算）
      setOpen(true)
      scrolling.current = animateScroll(
        () => clamp(el.getBoundingClientRect().top + window.scrollY - SCROLL_GAP, 0, maxScroll()),
        OPEN_SCROLL_MS,
      )
      return
    }
    // 收起：先算好收合後的最終位置，用和收合動畫同一條曲線捲過去。
    // 這樣捲動位置永遠不會超過頁面變短後的底線，瀏覽器就不會硬把畫面拉上去
    const contentH = innerRef.current?.offsetHeight ?? 0
    const finalMax = Math.max(0, maxScroll() - contentH)
    const headTop = el.getBoundingClientRect().top
    // 標題已經在畫面裡就不特地移動；被捲到上面看不到時，才把它帶回來
    const desired = headTop >= 0 ? window.scrollY : window.scrollY + headTop - SCROLL_GAP
    const final = clamp(desired, 0, finalMax)
    setOpen(false)
    scrolling.current = animateScroll(() => final, CLOSE_MS)
  }

  return (
    <section ref={ref} className={`h-acc tone-${tone} ${open ? 'open' : ''}`}>
      <button type="button" className="h-acc-head" onClick={toggle} aria-expanded={open}>
        <span>{title}</span>
        <svg className="h-acc-icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M7.5 10l4.5 5 4.5-5z" />
        </svg>
      </button>
      <div className="h-acc-panel">
        <div className="h-acc-inner" ref={innerRef}>
          <div className="h-acc-body">{children}</div>
        </div>
      </div>
    </section>
  )
}

// ---------- 日期描述框 ----------
function DayDetail({ dateKey, month, day, weekday, entry, onAddEvent, onSaveDiary }) {
  const pet = usePet()
  const [addingEvent, setAddingEvent] = useState(false)
  const [ev, setEv] = useState({ time: '', icon: ICONS[0], title: '' })
  const [editingDiary, setEditingDiary] = useState(false)
  const [diary, setDiary] = useState(entry?.diary ?? '')

  const events = entry?.events ?? []
  const hasDiary = Boolean(entry?.diary)

  const submitEvent = (e) => {
    e.preventDefault()
    if (!ev.title.trim()) return
    onAddEvent(dateKey, { ...ev, title: ev.title.trim() })
    setEv({ time: '', icon: ICONS[0], title: '' })
    setAddingEvent(false)
  }

  const submitDiary = (e) => {
    e.preventDefault()
    onSaveDiary(dateKey, diary.trim())
    setEditingDiary(false)
  }

  return (
    <article className="h-detail" aria-live="polite">
      <h2 className="h-detail-date">
        {month}月{day}日<small>（{WEEKDAYS[weekday]}）</small>
      </h2>

      {/* 預定事項 */}
      <div className="h-detail-part">
        {events.map((e, i) => (
          <p key={i} className="h-event">
            <span className="h-event-icon" aria-hidden="true">{e.icon}</span>
            <span className="h-event-name">{pet.name}</span>
            {e.time && <span className="h-event-time">{e.time}</span>}
            <span className="h-event-title">{e.title}</span>
          </p>
        ))}
        {addingEvent ? (
          <form className="h-form" onSubmit={submitEvent}>
            <div className="h-icon-pick" role="radiogroup" aria-label="圖示">
              {ICONS.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  role="radio"
                  aria-checked={ev.icon === ic}
                  className={ev.icon === ic ? 'on' : ''}
                  onClick={() => setEv({ ...ev, icon: ic })}
                >
                  {ic}
                </button>
              ))}
            </div>
            <div className="h-form-row">
              <input type="time" value={ev.time} onChange={(e) => setEv({ ...ev, time: e.target.value })} aria-label="時間" />
              <input
                value={ev.title}
                onChange={(e) => setEv({ ...ev, title: e.target.value })}
                placeholder="要做什麼呢？"
                aria-label="事項"
                autoFocus
              />
            </div>
            <div className="h-form-actions">
              <button type="button" className="h-btn-ghost" onClick={() => setAddingEvent(false)}>取消</button>
              <button type="submit" className="h-btn">儲存</button>
            </div>
          </form>
        ) : (
          <button type="button" className={`h-add ${events.length ? 'small' : ''}`} onClick={() => setAddingEvent(true)}>
            ＋ 新增預定事項
          </button>
        )}
      </div>

      <hr className="h-detail-sep" />

      {/* 心情日記 */}
      <div className="h-detail-part">
        {editingDiary ? (
          <form className="h-form" onSubmit={submitDiary}>
            <textarea
              rows={3}
              value={diary}
              onChange={(e) => setDiary(e.target.value)}
              placeholder={`今天的 ${pet.name} ……`}
              aria-label="心情日記"
              autoFocus
            />
            <div className="h-form-actions">
              <button type="button" className="h-btn-ghost" onClick={() => { setDiary(entry?.diary ?? ''); setEditingDiary(false) }}>取消</button>
              <button type="submit" className="h-btn">儲存</button>
            </div>
          </form>
        ) : hasDiary ? (
          <button type="button" className="h-diary" onClick={() => setEditingDiary(true)} aria-label="編輯日記">
            {entry.diary}
          </button>
        ) : (
          <button type="button" className="h-add" onClick={() => setEditingDiary(true)}>
            ＋ 新增日記
          </button>
        )}
      </div>
    </article>
  )
}

export default function History() {
  const [petIdx, setPetIdx] = useCurrentPet() // 與日常頁同步
  const pet = usePets()[petIdx]
  return (
    <PetContext.Provider value={pet}>
      {/* key 換寵物時整頁重新載入該寵物的資料 */}
      <HistoryPage key={pet.id} petIdx={petIdx} onSwitchPet={setPetIdx} />
    </PetContext.Provider>
  )
}

function PetSwitch({ petIdx, onSwitchPet }) {
  const pets = usePets()
  return (
    <div className="h-pet-switch" data-no-swipe role="tablist" aria-label="切換寵物">
      {pets.map((p, i) => (
        <button
          key={p.id}
          type="button"
          role="tab"
          aria-selected={i === petIdx}
          className={i === petIdx ? 'on' : ''}
          onClick={() => onSwitchPet(i)}
        >
          {p.name}
        </button>
      ))}
    </div>
  )
}

// 行事曆的資料：紀錄頁的月曆、寵物資料頁的用藥提醒共用
function useCalendar(pet) {
  const [data, setData] = useState(() => loadData(pet))

  useEffect(() => {
    try {
      localStorage.setItem(sk(pet, 'meow-history'), JSON.stringify(data))
    } catch {
      /* 忽略 */
    }
  }, [pet, data])

  const addEvent = (k, ev) =>
    setData((p) => ({ ...p, [k]: { ...p[k], events: [...(p[k]?.events ?? []), ev] } }))
  const saveDiary = (k, text) =>
    setData((p) => ({ ...p, [k]: { ...p[k], diary: text } }))

  // 用藥提醒：每筆事件帶上 tag，取消時一次移除
  const addReminders = (tag, list) =>
    setData((p) => {
      const next = { ...p }
      list.forEach(({ key, ev }) => {
        next[key] = { ...next[key], events: [...(next[key]?.events ?? []), { ...ev, tag }] }
      })
      return next
    })
  const removeReminders = (tag) =>
    setData((p) => {
      const next = {}
      Object.entries(p).forEach(([k, v]) => {
        const events = v.events?.filter((e) => e.tag !== tag)
        const entry = { ...v, events }
        if (!events?.length) delete entry.events
        if (entry.events || entry.diary) next[k] = entry
      })
      return next
    })
  return { data, addEvent, saveDiary, addReminders, removeReminders }
}

function Blobs() {
  return (
    <div className="h-blobs" aria-hidden="true">
      <svg className="h-blob coral" viewBox="0 0 200 160"><path d="M0 0h200c-6 40-40 52-78 58-44 7-58 44-82 86C28 162 10 160 0 156z" /></svg>
      <svg className="h-blob yellow" viewBox="0 0 200 140"><path d="M0 0h200v128c-30 18-62 0-80-24C98 76 60 70 30 44 12 28 2 14 0 0z" /></svg>
      <svg className="h-blob blue" viewBox="0 0 120 220"><path d="M120 0v220H40c-24-24-6-56 18-80 22-22 4-56 20-90C88 28 104 8 120 0z" /></svg>
      <svg className="h-blob green" viewBox="0 0 200 110"><path d="M0 0c30 10 52 40 86 54 34 14 80 14 114 56H0z" /></svg>
    </div>
  )
}

function ToTop() {
  const [showTop, setShowTop] = useState(false)

  // 往下滑超過一段距離才顯示「回到最上方」
  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 300)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <button
      type="button"
      className={`h-to-top ${showTop ? 'show' : ''}`}
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label="回到最上方"
      tabIndex={showTop ? 0 : -1}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14l6-6 6 6" /></svg>
    </button>
  )
}

function HistoryPage({ petIdx, onSwitchPet }) {
  const pet = usePet()
  const swipe = useSwipePet(petIdx, onSwitchPet)
  const [enterDir] = useState(consumeSwipeDir)
  const now = new Date()
  const [view, setView] = useState({ y: now.getFullYear(), m: now.getMonth() })
  const [selected, setSelected] = useState(null) // 一進頁面不預先展開任何日期
  const [lastSel, setLastSel] = useState(null) // 最後點過的日期：收合動畫期間繼續顯示它的內容
  const pickDay = (k) => {
    const next = k === selected ? null : k
    setSelected(next)
    if (next) setLastSel(next)
  }
  const { data, addEvent, saveDiary } = useCalendar(pet)

  const { y, m } = view
  const firstWeekday = new Date(y, m, 1).getDay()
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const todayKey = keyOf(now.getFullYear(), now.getMonth(), now.getDate())
  const cells = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7) cells.push(null)

  const shiftMonth = (delta) => {
    const d = new Date(y, m + delta, 1)
    setView({ y: d.getFullYear(), m: d.getMonth() })
    setSelected(null)
  }

  const selDay = selected && selected.startsWith(`${y}-${pad(m + 1)}`) ? Number(selected.slice(8)) : null

  return (
    <>
      {/* 放在換寵物的動畫外面，左右滑時背景也不會動 */}
      <Blobs />
    <div className={`history ${enterDir ? `swipe-in-${enterDir}` : ''}`} {...swipe}>
      <header className="h-top">
        <h1 className="sr-only">{pet.name} 的紀錄</h1>
        <PetSwitch petIdx={petIdx} onSwitchPet={onSwitchPet} />
        <div className="h-month">
          <button type="button" onClick={() => shiftMonth(-1)} aria-label="上個月">‹</button>
          <span className="h-month-label">
            <b>{m + 1}月</b>, {y}
          </span>
          <button type="button" onClick={() => shiftMonth(1)} aria-label="下個月">›</button>
        </div>
      </header>

      {/* 月曆 */}
      <div className="h-cal" role="grid" aria-label={`${y}年${m + 1}月`}>
        {WEEKDAYS.map((w) => (
          <div key={w} className="h-wd" role="columnheader">{w}</div>
        ))}
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} className="h-cell empty" />
          const k = keyOf(y, m, d)
          const entry = data[k]
          const icons = entry?.events?.map((e) => e.icon) ?? []
          return (
            <button
              key={k}
              type="button"
              role="gridcell"
              className={[
                'h-cell',
                entry?.diary ? 'has-diary' : '',
                k === selected ? 'selected' : '',
                k === todayKey ? 'today' : '',
              ].join(' ')}
              onClick={() => pickDay(k)}
              aria-pressed={k === selected}
              aria-label={`${m + 1}月${d}日${icons.length ? '，有預定事項' : ''}${entry?.diary ? '，有日記' : ''}`}
            >
              <span className="h-num">{d}</span>
              {icons.length > 0 && (
                <span className="h-icons" aria-hidden="true">
                  {icons.slice(0, 2).join('')}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <p className="h-legend">
        <span><i className="sw diary" />有日記</span>
        <span><i className="sw icon">💉</i>有預定事項</span>
      </p>

      {/* 點日期後慢慢展開；收起時保留最後一天的內容，等收合動畫播完 */}
      {lastSel && (
        <div className={`h-day-collapse ${selDay ? 'open' : ''}`} inert={!selDay}>
          <div className="h-day-inner">
            <DayDetail
              key={lastSel}
              dateKey={lastSel}
              month={Number(lastSel.slice(5, 7))}
              day={Number(lastSel.slice(8))}
              weekday={new Date(Number(lastSel.slice(0, 4)), Number(lastSel.slice(5, 7)) - 1, Number(lastSel.slice(8))).getDay()}
              entry={data[lastSel]}
              onAddEvent={addEvent}
              onSaveDiary={saveDiary}
            />
          </div>
        </div>
      )}

      <ToTop />
    </div>
    </>
  )
}

// 寵物資料頁：在日常頁點寵物名字進來，疾病、傷病、體檢等五個摺疊區
export function PetHealth() {
  const [petIdx] = useCurrentPet()
  const pet = usePets()[petIdx]
  return (
    <PetContext.Provider value={pet}>
      <PetHealthPage key={pet.id} />
    </PetContext.Provider>
  )
}

function PetHealthPage() {
  const pet = usePet()
  const navigate = useNavigate()
  const fromRecords = useLocation().state?.fromRecords
  const { addReminders, removeReminders } = useCalendar(pet)
  const sectionCtx = { onAddReminders: addReminders, onRemoveReminders: removeReminders }

  // 進來和離開都從最上面開始看
  useEffect(() => {
    window.scrollTo(0, 0)
    return () => window.scrollTo(0, 0)
  }, [])

  // 從日常頁點進來就退回上一頁；直接開網址的話改去日常頁
  const back = () => (fromRecords ? navigate(-1) : navigate('/records', { replace: true }))

  return (
    <>
      <Blobs />
      <div className="history">
        <header className="h-pet">
          <button type="button" className="h-back" onClick={back} aria-label="返回日常">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
          {pet.photo && <img className="h-pet-photo" src={pet.photo} alt="" />}
          <div className="h-pet-info">
            <h1 className="h-pet-name">{pet.name}</h1>
            <p>{[pet.breed, ageShort(pet.birthday)].filter(Boolean).join('・')}</p>
          </div>
        </header>

        {/* 五個摺疊頁 */}
        <div className="h-accs">
          {SECTIONS.map((s) => (
            <Accordion key={s.title} title={s.title} tone={s.tone}>
              {typeof s.body === 'function' ? s.body(sectionCtx) : s.body}
            </Accordion>
          ))}
        </div>

        <ToTop />
      </div>
    </>
  )
}
