import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import PetArt from '../components/PetArt.jsx'
import { historyKey, useCurrentPet, usePets } from '../petStore.js'
import { seedList, spayOf } from '../petSeed.js'
import { ageShort } from '../petContext.js'
import { MAX_DOSES, clockOf, dosesOf, keyOf, loadData, pad, routeOf, saveData, saveDay, store, todayISO, withReminders, withoutReminders } from '../calendar.js'
import { VoiceButton } from '../VoiceInput.jsx'
import MonthlyReport from './MonthlyReport.jsx'
import Disclaimer from '../Disclaimer.jsx'
import { parseDisease, parseInjury, parseMed, parseOther, parseVaccine, parseVisit } from '../voiceParse.js'
import PageHead from '../components/PageHead.jsx'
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

// ---------- 定期體檢 & 疫苗（假資料） ----------


// ---------- 看診記錄（假資料：有問題才去，可能連續回診） ----------

const AI_PENDING = ['AI 正在判讀上傳的資料，完成後會顯示建議。']

// 存在 localStorage 的清單，第一次使用假資料
function readList(key, seed) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? seed
  } catch {
    return seed
  }
}

function useStoredList(key, seed) {
  const [list, setList] = useState(() => readList(key, seed))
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
// 新紀錄加進清單的兩種方式：依日期新到舊、接在最後面
const addByDate = (list, entry) => [entry, ...list].sort(byDateDesc)
const addToEnd = (list, entry) => [...list, entry]

// 照片欄：有照片顯示照片，沒有就是灰色框
function Photo({ src, label }) {
  return src ? (
    <img className="h-report-photo" src={src} alt={label} />
  ) : (
    <div className="h-report-photo" role="img" aria-label={`${label}（尚未上傳）`}>{label}</div>
  )
}

// 詳細資料每張卡片的開頭：標題（可加小標籤）→ 日期、醫院；有照片的放右邊
function CardHead({ title, tag, date, place, photo }) {
  return (
    <div className="h-card-head">
      <div className="h-card-info">
        <p className={`h-card-title ${/^[\d.]+$/.test(title) ? 'is-date' : ''}`}>{title}{tag}</p>
        {(date || place) && (
          <p className="h-card-meta">
            {date && <span className="h-card-date">{date}</span>}
            {place && <span>{place}</span>}
          </p>
        )}
      </div>
      {photo}
    </div>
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

// 詳細資料裡的「新增」：打開和月曆同一種新增頁。typeId 見 RECORD_TYPES
function AddLink({ typeId }) {
  const { section } = useParams()
  const type = RECORD_TYPES.find((t) => t.id === typeId)
  return (
    <Link to={`/records/health/${section}/${typeId}`} state={{ inApp: true }} className="h-add h-add-block" onClick={rememberScroll}>
      ＋ {type.title}
    </Link>
  )
}

// 從詳細資料點去新增／修改，回來時停在原本的位置
let lastScroll = null
const rememberScroll = () => {
  lastScroll = { path: location.pathname, y: window.scrollY }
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

// ---------- 新增表單：詳細資料的各頁和「新增紀錄」頁共用 ----------
// date：預先填好的日期（從月曆點進來時）；onSave 收到整理好的一筆紀錄
function CheckupForm({ date = '', onSave, onCancel }) {
  const [form, setForm] = useState({ date, hospital: '', photo: null })
  const submit = (e) => {
    e.preventDefault()
    if (!form.date || !form.hospital.trim()) return
    onSave({ ...form, date: toDot(form.date), ai: AI_PENDING })
  }
  return (
    <form className="h-form h-card-form" onSubmit={submit}>
      <div className="h-form-row">
        <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="體檢日期" required />
        <input value={form.hospital} onChange={(e) => setForm({ ...form, hospital: e.target.value })} placeholder="寵物醫院" aria-label="寵物醫院" required />
      </div>
      <div className="h-form-row">
        <PhotoPicker value={form.photo} onChange={(p) => setForm({ ...form, photo: p })} label="上傳報告" />
        <p className="h-form-hint">上傳體檢報告照片後，AI 會自動判讀並給出建議。</p>
      </div>
      <FormActions onCancel={onCancel} />
    </form>
  )
}

function VaccineForm({ date = '', onSave, onCancel }) {
  const pet = usePet()
  const vaccineTypes = VACCINE_TYPES[pet.species]
  const [form, setForm] = useState({ date, name: '狂犬病', custom: '', place: '', note: '' })
  const type = vaccineTypes.includes(form.name) ? form.name : vaccineTypes[0] // 換成另一種動物時，疫苗種類也不同
  const submit = (e) => {
    e.preventDefault()
    if (!form.date || !form.place.trim()) return
    const name = type === '其他' ? form.custom.trim() || '其他' : type
    onSave({ date: toDot(form.date), name, place: form.place.trim(), note: form.note.trim() })
  }
  return (
    <form className="h-form h-card-form" onSubmit={submit}>
      <FormVoice
        title="用說的新增接種紀錄"
        examples={
          pet.species === 'dog'
            ? ['昨天在汪汪町動物醫院打十合一，打完有點沒精神', '9月13號打狂犬病疫苗，地點好鄰居動物醫院']
            : ['昨天在毛孩森林動物醫院打五合一，回家睡了一整天', '9月13號打狂犬病疫苗，地點小貓掌動物醫院']
        }
        parse={(t) => parseVaccine(t, vaccineTypes)}
        onApply={(p) => setForm((f) => ({ ...f, ...p }))}
      />
      <div className="h-form-row">
        <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="接種日期" required />
        <select value={type} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="疫苗種類">
          {vaccineTypes.map((n) => <option key={n}>{n}</option>)}
        </select>
      </div>
      {type === '其他' && (
        <input
          value={form.custom}
          onChange={(e) => setForm({ ...form, custom: e.target.value })}
          placeholder="輸入疫苗名稱，例如：貓白血病疫苗"
          aria-label="疫苗名稱"
          required
          autoFocus
        />
      )}
      <input value={form.place} onChange={(e) => setForm({ ...form, place: e.target.value })} placeholder="接種地點" aria-label="接種地點" required />
      <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="備註（選填）" aria-label="備註" />
      <FormActions onCancel={onCancel} />
    </form>
  )
}

function VisitForm({ date = '', onSave, onCancel }) {
  const [form, setForm] = useState({ date, hospital: '', reason: '', photo: null, reminders: '' })
  const submit = (e) => {
    e.preventDefault()
    if (!form.date || !form.hospital.trim() || !form.reason.trim()) return
    const reminders = form.reminders
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text) => ({ icon: '📌', text }))
    onSave({ date: toDot(form.date), hospital: form.hospital.trim(), reason: form.reason.trim(), photo: form.photo, reminders, ai: AI_PENDING })
  }
  return (
    <form className="h-form h-card-form" onSubmit={submit}>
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
      <FormActions onCancel={onCancel} />
    </form>
  )
}

function DiseaseForm({ date = '', onSave, onCancel }) {
  const [form, setForm] = useState({ name: '', date, place: '', desc: '', impact: '' })
  const submit = (e) => {
    e.preventDefault()
    if (!form.name.trim()) return
    onSave({ name: form.name.trim(), date: form.date ? toDot(form.date) : '', place: form.place.trim(), desc: form.desc.trim(), impact: form.impact.trim() })
  }
  return (
    <form className="h-form h-card-form" onSubmit={submit}>
      <FormVoice
        title="用說的新增疾病紀錄"
        examples={[
          '11月3號在好鄰居動物醫院看感冒，打了一針還開了藥，之後要注意保暖',
          '皮膚過敏，換季就一直抓，換了低敏飼料，以後散步回來要擦腳',
        ]}
        parse={parseDisease}
        onApply={(p) => setForm((f) => ({ ...f, ...p }))}
      />
      <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="生什麼病？例如：感冒、過敏" aria-label="病名" required />
      <div className="h-form-row">
        <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="日期（選填）" />
        <input value={form.place} onChange={(e) => setForm({ ...form, place: e.target.value })} placeholder="地點（選填）" aria-label="地點" />
      </div>
      <textarea rows={2} value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} placeholder="怎麼處理的？" aria-label="處理經過" />
      <textarea rows={2} value={form.impact} onChange={(e) => setForm({ ...form, impact: e.target.value })} placeholder="之後要注意的地方" aria-label="之後要注意" />
      <FormActions onCancel={onCancel} />
    </form>
  )
}

// med：修改既有的用藥時帶入；onDelete 有給才會出現刪除
function MedForm({ med, date = '', onSave, onCancel, onDelete }) {
  const [form, setForm] = useState(
    med ? { ...med, start: med.start ?? '' } : { kind: 'fixed', name: '', every: '每天', times: 1, days: '', start: date || todayISO(), time: '09:00', note: '', remind: false },
  )
  const [asking, setAsking] = useState(false)
  const clock = clockOf(form)
  const submit = (e) => {
    e.preventDefault()
    if (!form.name.trim()) return
    const next = { ...form, id: med?.id ?? `m${Date.now()}`, name: form.name.trim(), note: form.note.trim(), times: Number(form.times) || 1, route: routeOf(form) }
    delete next.clock
    if (dosesOf(next) > 1) {
      next.clock = clockOf(form).sort()
      next.time = next.clock[0]
    }
    // 「已用完」的藥改了日期或天數，代表又開始吃了
    if (next.ended && (next.start !== (med.start ?? '') || String(next.days) !== String(med.days))) delete next.ended
    if (!next.start) delete next.start
    onSave(next)
  }
  return (
    <form className="h-form h-card-form" onSubmit={submit}>
      <FormVoice
        title={med ? '用說的修改用藥' : '用說的新增用藥'}
        examples={[
          '止癢藥一天兩次，吃七天，早上九點，要提醒',
          '每個月一次心絲蟲預防藥，晚上八點，記得拌在罐頭裡',
        ]}
        parse={parseMed}
        onApply={(p) => setForm((f) => ({ ...f, ...p, clock: undefined }))}
      />
      <div className="h-form-row">
        <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label="用藥類型">
          <option value="fixed">固定用藥</option>
          <option value="short">短期治療</option>
        </select>
        {/* 還沒選之前跟著藥名猜，例如藥水、藥膏是外用 */}
        <select value={routeOf(form)} onChange={(e) => setForm({ ...form, route: e.target.value })} aria-label="內服或外用">
          <option value="oral">內服</option>
          <option value="topical">外用</option>
        </select>
      </div>
      <div className="h-form-row">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="什麼藥？" aria-label="藥名" required />
      </div>
      <div className="h-form-row h-freq-row">
        <select value={form.every} onChange={(e) => setForm({ ...form, every: e.target.value, clock: undefined })} aria-label="頻率">
          {EVERY.map((x) => <option key={x}>{x}</option>)}
        </select>
        <input type="number" min="1" max={form.every === '每天' ? MAX_DOSES : 31} value={form.times} onChange={(e) => setForm({ ...form, times: e.target.value, clock: undefined })} aria-label="次數" />
        <span>次</span>
        <input type="number" min="1" max="730" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} placeholder="共幾天" aria-label="用藥天數（選填）" />
        <span>天</span>
      </div>
      <label className="h-form-row h-center">
        <span className="h-med-start">開始日期</span>
        <input type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
      </label>
      {/* 一天吃好幾次：每次各自填時間 */}
      {clock.length > 1 && (
        <div className="h-doses">
          {clock.map((t, i) => (
            <label key={i}>
              第 {i + 1} 次
              <input type="time" value={t} onChange={(e) => setForm({ ...form, clock: clock.map((x, j) => (j === i ? e.target.value : x)) })} />
            </label>
          ))}
        </div>
      )}
      <div className="h-form-row">
        {clock.length === 1 && <input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} aria-label="提醒時間" />}
        <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="備註（選填）" aria-label="備註" />
      </div>
      <div className="h-form-row h-center">
        <ReminderToggle on={form.remind} onChange={(on) => setForm({ ...form, remind: on })} />
        <span className="h-form-hint">選 Yes 會從開始日期排進月曆</span>
      </div>
      <FormActions onCancel={onCancel} />
      {onDelete && (
        <div className="h-delete">
          {asking ? (
            <>
              <p>確定刪除「{med.name}」？{med.remind && '月曆上的用藥提醒也會一起刪除，'}無法復原。</p>
              <div className="h-form-actions">
                <button type="button" className="h-btn-ghost" onClick={() => setAsking(false)}>先不要</button>
                <button type="button" className="h-btn-delete solid" onClick={onDelete}>確定刪除</button>
              </div>
            </>
          ) : (
            <button type="button" className="h-btn-delete" onClick={() => setAsking(true)}>刪除這筆用藥</button>
          )}
        </div>
      )}
    </form>
  )
}

function OtherForm({ date = '', onSave, onCancel }) {
  const [form, setForm] = useState({ label: '', text: '' })
  const submit = (e) => {
    e.preventDefault()
    if (!form.text.trim()) return
    onSave({ label: form.label.trim() || '其他', text: form.text.trim(), ...(date && { date: toDot(date) }) })
  }
  return (
    <form className="h-form h-card-form" onSubmit={submit}>
      <FormVoice
        title="用說的新增其他紀錄"
        examples={['很怕吸塵器的聲音，一開就躲起來', '有保寵物保險，每年三月要續保']}
        parse={parseOther}
        onApply={(p) => setForm((f) => ({ ...f, ...p }))}
      />
      <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="標籤，例如：晶片、個性、習慣" aria-label="標籤" />
      <textarea rows={2} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder="想記下來的事…" aria-label="內容" required />
      <FormActions onCancel={onCancel} />
    </form>
  )
}

function InjuryForm({ date = '', onSave, onCancel }) {
  const [form, setForm] = useState({ type: '傷病', title: '', date, hospital: '', desc: '', impact: '' })
  const submit = (e) => {
    e.preventDefault()
    if (!form.title.trim() || !form.desc.trim()) return
    onSave({
      type: form.type,
      title: form.title.trim(),
      date: form.date ? toDot(form.date) : '',
      hospital: form.hospital.trim(),
      desc: form.desc.trim(),
      impact: form.impact.trim(),
      advice: AI_PENDING,
    })
  }
  return (
    <form className="h-form h-card-form" onSubmit={submit}>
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
      <FormActions onCancel={onCancel} />
    </form>
  )
}

// 「新增紀錄」可以選的種類。日常小紀錄存在月曆那一天，其他的和詳細資料裡是同一份清單
// title：從詳細資料新增時的標題；about：在月曆當天顯示的一行文字
const RECORD_TYPES = [
  { id: 'diary', icon: '📝', label: '日常小紀錄' },
  { id: 'visit', icon: '🩺', label: '看病紀錄', title: '新增看診紀錄', key: 'meow-visits', seed: 'visits', add: addByDate, Form: VisitForm, about: (x) => [x.reason, x.hospital] },
  { id: 'med', icon: '💊', label: '用藥', title: '新增用藥', key: 'meow-meds', seed: 'meds', add: addToEnd, Form: MedForm, about: (x) => [`開始用${x.name}`, freqText(x)] },
  { id: 'checkup', icon: '📋', label: '體檢', title: '新增體檢紀錄', key: 'meow-checkups', seed: 'checkups', add: addByDate, Form: CheckupForm, about: (x) => [x.hospital] },
  { id: 'vaccine', icon: '💉', label: '疫苗', title: '新增接種紀錄', key: 'meow-vaccines-v2', seed: 'vaccines', add: addByDate, Form: VaccineForm, about: (x) => [x.name, x.place] },
  { id: 'injury', icon: '🩹', label: '受傷／手術', title: '新增傷病 / 手術紀錄', key: 'meow-injuries', seed: 'injuries', add: addToEnd, Form: InjuryForm, about: (x) => [x.title, x.hospital] },
  { id: 'disease', icon: '🤒', label: '疾病', title: '新增疾病紀錄', key: 'meow-diseases', seed: 'diseases', add: addToEnd, Form: DiseaseForm, about: (x) => [x.name, x.place] },
  { id: 'other', icon: '📌', label: '其他', title: '新增其他紀錄', key: 'meow-others', seed: 'others', add: addToEnd, Form: OtherForm, about: (x) => [x.label, x.text] },
]
const MED = RECORD_TYPES.find((t) => t.id === 'med')
const dayOf = (x) => x.start ?? x.date?.replaceAll('.', '-') // 用藥記的是開始日期
const readRecords = (pet, type) => readList(sk(pet, type.key), seedList(pet, type.seed))

// 一隻寵物有日期的紀錄，照日期分好：{ '2026-12-03': [{ type, id, text }] }（只有用藥有 id）
function recordsByDay(pet) {
  const out = {}
  for (const type of RECORD_TYPES) {
    if (!type.key) continue
    for (const x of readRecords(pet, type)) {
      const day = dayOf(x)
      if (day) (out[day] ??= []).push({ type, id: x.id, text: type.about(x).filter(Boolean).join(' · ') })
    }
  }
  return out
}

function CheckupVaccine() {
  const pet = usePet()
  const [checkups] = useStoredList(sk(pet, 'meow-checkups'), seedList(pet, 'checkups'))
  const [vaccines] = useStoredList(sk(pet, 'meow-vaccines-v2'), seedList(pet, 'vaccines'))

  return (
    <>
      <h3 className="h-sub">年度體檢</h3>
      <AddLink typeId="checkup" />
      {checkups.map((c) => (
        <div key={c.date + c.hospital} className="h-checkup">
          <CardHead title={c.date} place={c.hospital} photo={<Photo src={c.photo} label="報告照片" />} />
          <AiBox items={c.ai} />
        </div>
      ))}
      <Disclaimer />

      <h3 className="h-sub">疫苗接種</h3>
      <AddLink typeId="vaccine" />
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
  const [visits] = useStoredList(sk(pet, 'meow-visits'), seedList(pet, 'visits'))

  return (
    <>
      <AddLink typeId="visit" />
      {visits.map((v) => (
        <div key={v.date + v.reason} className="h-checkup">
          <CardHead
            title={v.reason}
            tag={v.followUp && <span className="h-visit-tag">{v.followUp === 1 ? '初診' : `第 ${v.followUp} 次回診`}</span>}
            date={v.date}
            place={v.hospital}
            photo={<Photo src={v.photo} label="看診單" />}
          />
          {v.reminders.length > 0 && (
            <ul className="h-reminders">
              {v.reminders.map((r) => (
                <li key={r.text}><span aria-hidden="true">{r.icon}</span>{r.text}</li>
              ))}
            </ul>
          )}
          <AiBox items={v.ai} title="✦ AI 綜合建議" />
        </div>
      ))}
      <Disclaimer />
    </>
  )
}

// ---------- 疾病史 & 用藥（假資料，飼主口吻） ----------

const EVERY = ['每天', '每週', '每月']
// kind：fixed 固定用藥 / short 短期治療用藥；remind 是否已加入行事曆提醒

const ROUTE = { oral: '內服', topical: '外用' }
const freqText = (m) => `${m.every} ${m.times} 次${m.days ? `，共 ${m.days} 天` : ''}`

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

function MedicalHistory({ onMedChange }) {
  const pet = usePet()
  const [diseases] = useStoredList(sk(pet, 'meow-diseases'), seedList(pet, 'diseases'))
  const [meds, setMeds] = useStoredList(sk(pet, 'meow-meds'), seedList(pet, 'meds'))
  const [toast, setToast] = useState('')

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2500)
    return () => clearTimeout(t)
  }, [toast])

  // 用藥有變動：更新月曆上的提醒
  const changed = (med) => {
    onMedChange(med)
    if (med.remind) setToast(`「${med.name}」的提醒已排進「紀錄」月曆`)
  }
  const replaceMed = (med) => {
    setMeds((l) => l.map((x) => (x.id === med.id ? med : x)))
    changed(med)
  }
  const setRemind = (med, on) => {
    if (on === med.remind) return
    replaceMed({ ...med, remind: on })
    if (!on) setToast(`已移除「${med.name}」的提醒`)
  }
  const sortedDiseases = [...diseases].sort((a, b) => (b.date || '9').localeCompare(a.date || '9'))

  const medGroup = (kind, label) => {
    const items = meds.filter((m) => m.kind === kind)
    return (
      <div className="h-group">
        <h4 className="h-sub-sm">{label}</h4>
        {items.length === 0 && <p className="h-ph">暫無</p>}
        {items.map((m) => (
          <div key={m.id} className={`h-med ${m.ended ? 'ended' : ''}`}>
            <p className="h-med-name">
              {m.name}
              {m.ended && <span className="h-med-ended">已用完</span>}
            </p>
            <p className="h-med-freq">{ROUTE[routeOf(m)]} · {freqText(m)}{m.time && ` · ${clockOf(m).join('、')}`}</p>
            {m.start && <p className="h-med-note">{toDot(m.start)} 開始</p>}
            {m.note && <p className="h-med-note">{m.note}</p>}
            <div className="h-med-foot">
              <ReminderToggle on={m.remind} onChange={(on) => setRemind(m, on)} disabled={m.ended} />
              <Link to={`/records/health/medical/med?med=${m.id}`} state={{ inApp: true }} className="h-med-edit" onClick={rememberScroll} aria-label={`修改或刪除${m.name}`}>修改</Link>
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <>
      <h3 className="h-sub">疾病史</h3>
      <AddLink typeId="disease" />
      {sortedDiseases.map((d) => (
        <div key={d.name + d.date} className="h-checkup">
          <CardHead title={d.name} date={d.date} place={d.place} />
          <dl className="h-injury-dl">
            {d.desc && (<><dt>處理方式</dt><dd>{d.desc}</dd></>)}
            {d.impact && (<><dt>之後要注意</dt><dd>{d.impact}</dd></>)}
          </dl>
        </div>
      ))}

      <h3 className="h-sub">用藥</h3>
      <AddLink typeId="med" />
      {medGroup('fixed', '固定用藥')}
      {medGroup('short', '短期治療用藥')}

      {toast && <p className="h-toast" role="status">{toast}</p>}
    </>
  )
}

// 詳細資料的五個頁面；id 是網址 /records/health/<id>
const SECTIONS = [
  { id: 'medical', title: '疾病史 & 用藥', body: (ctx) => <MedicalHistory {...ctx} /> },
  { id: 'injury', title: '傷病史 & 手術史', body: () => <InjurySurgery /> },
  { id: 'checkup', title: '定期體檢 & 疫苗接種紀錄', body: () => <CheckupVaccine /> },
  { id: 'visits', title: '看診記錄', body: () => <Visits /> },
  { id: 'others', title: '生育、結紮與其他', body: () => <Reproduction /> },
]

// 選單下方圖塊進來的頁面
const REPORT = { id: 'report', title: '當月匯表', body: (ctx) => <MonthlyReport pet={ctx.pet} /> }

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
      <h3 className="h-sub">生育<YesNoPick yes={births.length > 0} /></h3>
      {births.map((b, i) => (
        <div key={b.date} className="h-checkup">
          <CardHead title={`第${['一', '二', '三'][i]}胎`} date={b.date} place={b.hospital} />
          <p className="h-kittens">
            <span aria-hidden="true">{'🐾'.repeat(b.kittens)}</span>
            共 <b>{b.kittens}</b> 隻
          </p>
          <p className="h-note">{b.note}</p>
        </div>
      ))}

      <h3 className="h-sub">結紮<YesNoPick yes={Boolean(spay)} /></h3>
      {spay?.date && (
        <div className="h-checkup">
          <CardHead title={spay.date} place={spay.hospital} />
          <p className="h-note">{spay.note}</p>
        </div>
      )}

      <h3 className="h-sub">其他</h3>
      <Others />
    </>
  )
}

// 不屬於體檢、疫苗、看診、生育結紮的其他狀況（飼主口吻）

function Others() {
  const pet = usePet()
  const [list] = useStoredList(sk(pet, 'meow-others'), seedList(pet, 'others'))

  return (
    <>
      <AddLink typeId="other" />
      <ul className="h-others">
        {list.map((o, i) => (
          <li key={o.label + i}>
            <span className="h-other-label">{o.label}</span>
            <span>{o.text}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

// ---------- 傷病史 & 手術史（假資料；先天狀況沒有日期就不記） ----------
// type：傷病（含先天）/ 手術；congenital 為先天，不另外標註

function InjuryCard({ x }) {
  return (
    <div className="h-checkup">
      <CardHead
        title={x.title}
        tag={!x.congenital && <span className={`h-injury-type t-${x.type}`}>{x.type}</span>}
        date={x.date}
        place={x.hospital}
      />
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
  const [list] = useStoredList(sk(pet, 'meow-injuries'), seedList(pet, 'injuries'))

  // 傷病一組、手術一組；組內有日期的依新到舊，沒日期（先天）放最前面
  const sortGroup = (arr) => [...arr].sort((a, b) => (b.date || '9').localeCompare(a.date || '9'))
  const groups = [
    { name: '傷病', items: sortGroup(list.filter((x) => x.type !== '手術')) },
    { name: '手術', items: sortGroup(list.filter((x) => x.type === '手術')) },
  ]

  return (
    <>
      <AddLink typeId="injury" />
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

// ---------- 月曆：所有寵物共用一本，行程寫上名字分辨是誰的 ----------
function PetTag({ pet }) {
  return <span className="h-tag h-mark">{pet.name}</span>
}

// 這筆行程／紀錄是誰的；只有一隻寵物時不用選
function PetPick({ pets, value, onChange }) {
  if (pets.length < 2) return null
  return (
    <section className="h-step">
      <h2 className="h-label">哪一隻寵物？</h2>
      <div className="h-pet-pick" role="radiogroup" aria-label="哪一隻寵物">
        {pets.map((pet) => (
          <button
            key={pet.id}
            type="button"
            role="radio"
            aria-checked={pet.id === value}
            className={`h-tag ${pet.id === value ? 'on' : ''}`}
            onClick={() => onChange(pet.id)}
          >
            {pet.name}
          </button>
        ))}
      </div>
    </section>
  )
}

// 點日期後展開的內容；owners：[{ pet, entry, records }]，每隻寵物這一天的資料。新增和修改都到另一頁
function DayDetail({ dateKey, owners }) {
  const events = eventsOf(owners)
  const hasRecord = owners.some((o) => o.entry?.diary || o.records.length)

  return (
    <article className="h-detail" aria-live="polite">
      <h2 className="h-detail-date"><DateText dateKey={dateKey} /></h2>

      <div className="h-detail-part">
        <h3 className="h-label">預定事項</h3>
        {events.map(({ pet, e }, i) => (
          <p key={i} className="h-event">
            <PetTag pet={pet} />
            <span className="h-event-icon" aria-hidden="true">{e.icon}</span>
            {e.time && <span className="h-event-time">{e.time}</span>}
            <span className="h-event-title">{e.title}</span>
          </p>
        ))}
        <Link to={`/history/event/${dateKey}`} state={{ inApp: true }} className={`h-add ${events.length ? 'small' : ''}`}>＋ 新增預定事項</Link>
      </div>

      <hr className="h-detail-sep" />

      {/* 紀錄：日常小紀錄一隻寵物一天一篇，點文字可以修改 */}
      <div className="h-detail-part">
        <h3 className="h-label">紀錄</h3>
        {owners.filter((o) => o.entry?.diary || o.records.length).map(({ pet, entry, records }) => (
          <div key={pet.id} className="h-diary-item">
            <PetTag pet={pet} />
            {records.map(({ type, id, text }, i) => {
              const line = (
                <>
                  <span className="h-record-type"><span aria-hidden="true">{type.icon}</span> {type.label}</span>
                  <span>{text}</span>
                </>
              )
              // 用藥可以點進去修改或刪除
              return type.id === 'med' ? (
                <Link key={i} to={`/history/record/${dateKey}?edit=${pet.id}&med=${id}`} state={{ inApp: true }} className="h-record">
                  {line}<span className="h-menu-arrow" aria-hidden="true">›</span>
                </Link>
              ) : (
                <p key={i} className="h-record">{line}</p>
              )
            })}
            {entry?.diary && (
              <Link to={`/history/record/${dateKey}?edit=${pet.id}`} state={{ inApp: true }} className="h-diary" aria-label={`修改${pet.name}的日常小紀錄：${entry.diary}`}>
                {entry.diary}
              </Link>
            )}
          </div>
        ))}
        <Link to={`/history/record/${dateKey}`} state={{ inApp: true }} className={`h-add ${hasRecord ? 'small' : ''}`}>＋ 新增紀錄</Link>
      </div>
    </article>
  )
}

function DateText({ dateKey }) {
  const [y, m, d] = dateKey.split('-').map(Number)
  return <>{m}月{d}日<small>（{WEEKDAYS[new Date(y, m - 1, d).getDay()]}）</small></>
}

// 同一天所有寵物的行程，照時間排（沒填時間的放最前面）
function eventsOf(owners) {
  return owners
    .flatMap(({ pet, entry }) => (entry?.events ?? []).map((e) => ({ pet, e })))
    .sort((a, b) => (a.e.time ?? '').localeCompare(b.e.time ?? ''))
}

// 所有寵物的行事曆和紀錄：資料仍是一隻一份（同步、刪除寵物都以寵物為單位），畫面上合在一起
function useCalendars(pets) {
  const [all] = useState(() => Object.fromEntries(pets.map((p) => [p.id, { days: loadData(p), records: recordsByDay(p) }])))

  // 補進來的假資料要存起來
  useEffect(() => {
    pets.forEach((p) => all[p.id] && saveData(p, all[p.id].days))
  }, [pets, all])
  return all
}

// 詳細資料的用藥提醒：把提醒寫進這隻寵物的行事曆
function useReminders(pet) {
  const [data, setData] = useState(() => loadData(pet))

  useEffect(() => {
    saveData(pet, data)
  }, [pet, data])

  return {
    onMedChange: (med) => setData((p) => withReminders(p, med)),
  }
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

const isDay = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k ?? '') && !Number.isNaN(Date.parse(k))
const MAX_CHIPS = 3 // 一格最多放幾筆行程

// 日期字串（YYYY-MM-DD）的加減：週檢視用
const partsOf = (k) => k.split('-').map(Number)
const addDays = (k, n) => {
  const [y, m, d] = partsOf(k)
  const t = new Date(y, m - 1, d + n)
  return keyOf(t.getFullYear(), t.getMonth(), t.getDate())
}
const weekStartOf = (k) => {
  const [y, m, d] = partsOf(k)
  return addDays(k, -new Date(y, m - 1, d).getDay()) // 一週從星期日開始，和月曆一樣
}

// 週／月檢視：記在手機裡，從新增頁回來或下次打開都維持同一種
const VIEW_KEY = 'meow-history-view'
const readMode = () => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'month' ? 'month' : 'week'
  } catch {
    return 'week'
  }
}

// 左右滑動換頁：手指往左滑是下一頁，往右滑是上一頁（跟翻書一樣）
function useSwipe(onShift) {
  const start = useRef(null)
  return {
    onTouchStart: (e) => {
      const t = e.touches[0]
      start.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null
    },
    onTouchEnd: (e) => {
      const s = start.current
      start.current = null
      if (!s) return
      const t = e.changedTouches[0]
      const dx = t.clientX - s.x
      const dy = t.clientY - s.y
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) onShift(dx < 0 ? 1 : -1)
    },
  }
}

export default function History() {
  const pets = usePets()
  const now = new Date()
  const todayKey = keyOf(now.getFullYear(), now.getMonth(), now.getDate())
  // 選到的日期記在網址（?day=），從新增頁回來時才會停在同一天
  const [params, setParams] = useSearchParams()
  const day = params.get('day')
  const selected = isDay(day) ? day : null
  const setSelected = (k) => setParams(k ? { day: k } : {}, { replace: true })
  const [first] = useState(selected)
  const [mode, setModeState] = useState(readMode)
  const [view, setView] = useState(() => {
    const [y, m] = partsOf(selected ?? todayKey)
    return { y, m: m - 1 }
  })
  const [week, setWeek] = useState(() => weekStartOf(selected ?? todayKey)) // 這一週的星期日
  const [dir, setDir] = useState(0) // 換頁的方向：1 下一頁、-1 上一頁，決定滑進來的動畫
  const [lastSel, setLastSel] = useState(selected) // 最後點過的日期：收合動畫期間繼續顯示它的內容
  const pickDay = (k) => {
    const next = k === selected ? null : k
    setSelected(next)
    if (next) setLastSel(next)
  }
  const all = useCalendars(pets)
  const ownersOf = (k) => pets.map((pet) => ({ pet, entry: all[pet.id]?.days[k], records: all[pet.id]?.records[k] ?? [] }))

  // 月曆很高，點日期後把下面展開的內容捲進畫面
  const detailRef = useRef(null)
  useEffect(() => {
    if (!selected) return
    const id = setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), selected === first ? 60 : 520) // 等展開動畫播完；從新增頁回來時已經是展開的
    return () => clearTimeout(id)
  }, [selected, first])

  const { y, m } = view
  const firstWeekday = new Date(y, m, 1).getDay()
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const cells = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7) cells.push(null)
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(week, i))

  // 換到上一頁／下一頁：週檢視一次一週，月曆一次一個月
  const shift = (delta) => {
    setDir(delta)
    if (mode === 'week') {
      setWeek((w) => addDays(w, delta * 7))
    } else {
      const d = new Date(y, m + delta, 1)
      setView({ y: d.getFullYear(), m: d.getMonth() })
    }
    setSelected(null)
  }
  const swipe = useSwipe(shift)

  // 切換週／月：停在差不多的日子（選到的那天，或現在看的那一週／那個月）
  const setMode = (next) => {
    if (next === mode) return
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      /* 存不下就只在這次有效 */
    }
    setDir(0)
    if (next === 'month') {
      const [yy, mm] = partsOf(selected ?? (weekDays.includes(todayKey) ? todayKey : week))
      setView({ y: yy, m: mm - 1 })
    } else {
      const inMonth = (k) => k.startsWith(`${y}-${pad(m + 1)}`)
      setWeek(weekStartOf(selected && inMonth(selected) ? selected : inMonth(todayKey) ? todayKey : keyOf(y, m, 1)))
    }
    setModeState(next)
  }

  const showsToday = mode === 'week' ? weekDays.includes(todayKey) : todayKey.startsWith(`${y}-${pad(m + 1)}`)
  const goToday = () => {
    setDir(0)
    setWeek(weekStartOf(todayKey))
    setView({ y: now.getFullYear(), m: now.getMonth() })
    setSelected(null)
  }

  const visible = mode === 'week' ? weekDays.includes(selected) : selected?.startsWith(`${y}-${pad(m + 1)}`)
  const selDay = selected && visible ? selected : null
  const page = mode === 'week' ? week : `${y}-${m}` // 換頁時重新播放滑進來的動畫
  const slide = dir > 0 ? 'from-right' : dir < 0 ? 'from-left' : ''

  const [, wm1, wd1] = partsOf(weekDays[0])
  const [, wm2, wd2] = partsOf(weekDays[6])
  // 週檢視的高度跟「切到月曆時會看到的那個月」一樣，黑色邊線才會對齊
  const [ry, rm] = partsOf(selected ?? (weekDays.includes(todayKey) ? todayKey : week))
  const weekRows = Math.ceil((new Date(ry, rm - 1, 1).getDay() + new Date(ry, rm, 0).getDate()) / 7)

  return (
    <>
      <Blobs />
    <div className="history">
      <header className="h-top">
        <h1 className="sr-only">紀錄</h1>
        <div className="h-month">
          <button type="button" onClick={() => shift(-1)} aria-label={mode === 'week' ? '上一週' : '上個月'}>‹</button>
          {mode === 'week' ? (
            <span className="h-month-label h-week-label">
              <b>{wm1}/{wd1}</b> – <b>{wm2}/{wd2}</b>
            </span>
          ) : (
            <span className="h-month-label">
              <b>{m + 1}月</b>, {y}
            </span>
          )}
          <button type="button" onClick={() => shift(1)} aria-label={mode === 'week' ? '下一週' : '下個月'}>›</button>
        </div>
        <div className="h-mode" role="radiogroup" aria-label="顯示方式">
          {[['week', '週'], ['month', '月']].map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? 'on' : ''} onClick={() => setMode(id)}>
              {label}
            </button>
          ))}
        </div>
      </header>
      {!showsToday && (
        <p className="h-today-row">
          <button type="button" className="h-today-btn" onClick={goToday}>回到今天</button>
        </p>
      )}

      {mode === 'week' ? (
        /* 週檢視：一天一列，行程直接寫出來，字比較大 */
        <ul key={page} className={`h-week ${slide}`} {...swipe} style={{ '--rows': weekRows }} aria-label={`${wm1}月${wd1}日到${wm2}月${wd2}日`}>
          {weekDays.map((k) => {
            const [ky, km, kd] = partsOf(k)
            const owners = ownersOf(k)
            const events = eventsOf(owners).filter(({ e }) => !(e.dose > 1)) // 一天吃好幾次的藥只列一次
            const hasRecord = owners.some((o) => o.entry?.diary || o.records.length)
            const wd = new Date(ky, km - 1, kd).getDay()
            return (
              <li key={k}>
                <button
                  type="button"
                  className={['h-wrow', hasRecord ? 'has-diary' : '', k === selected ? 'selected' : '', k === todayKey ? 'today' : ''].join(' ')}
                  onClick={() => pickDay(k)}
                  aria-pressed={k === selected}
                >
                  <span className={`h-wdate ${wd === 0 || wd === 6 ? 'weekend' : ''}`}>
                    <span className="h-wdate-wd">週{WEEKDAYS[wd]}</span>
                    <span className="h-wdate-num">{kd}</span>
                    {(kd === 1 || k === weekDays[0]) && <span className="h-wdate-m">{km}月</span>}
                  </span>
                  <span className="h-wbody">
                    {events.map(({ pet, e }, j) => (
                      <span key={j} className="h-wevent">
                        <span aria-hidden="true">{e.icon}</span>
                        {e.time && <span className="h-event-time">{e.time}</span>}
                        <span className="h-mark">{pet.name}</span>
                        <span>{e.title}</span>
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
      <>
      {/* 月曆 */}
      <div key={page} className={`h-cal ${slide}`} {...swipe} style={{ '--rows': cells.length / 7 }} role="grid" aria-label={`${y}年${m + 1}月`}>
        {WEEKDAYS.map((w) => (
          <div key={w} className="h-wd" role="columnheader">{w}</div>
        ))}
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} className="h-cell empty" />
          const k = keyOf(y, m, d)
          const owners = ownersOf(k)
          const events = eventsOf(owners)
          const hasRecord = owners.some((o) => o.entry?.diary || o.records.length)
          const chips = events.filter(({ e }) => !(e.dose > 1)) // 一天吃好幾次的藥，格子裡只放一個
          const shown = chips.length > MAX_CHIPS ? MAX_CHIPS - 1 : chips.length
          return (
            <button
              key={k}
              type="button"
              role="gridcell"
              className={[
                'h-cell',
                hasRecord ? 'has-diary' : '',
                k === selected ? 'selected' : '',
                k === todayKey ? 'today' : '',
              ].join(' ')}
              onClick={() => pickDay(k)}
              aria-pressed={k === selected}
              aria-label={`${m + 1}月${d}日${events.map(({ pet, e }) => `，${pet.name}：${e.title}`).join('')}${hasRecord ? '，有紀錄' : ''}`}
            >
              <span className="h-num">{d}</span>
              {events.length > 0 && (
                <span className="h-chips" aria-hidden="true">
                  {chips.slice(0, shown).map(({ pet, e }, j) => (
                    <span key={j} className="h-chip"><i>{e.icon}</i><span className="h-mark">{pet.name}</span></span>
                  ))}
                  {chips.length > shown && <span className="h-chip-more">+{chips.length - shown}</span>}
                </span>
              )}
            </button>
          )
        })}
      </div>

      </>
      )}

      {/* 圖示說明：週、月都一樣 */}
      <p className="h-legend">
        <span><i className="sw diary" />有紀錄</span>
        <span><i className="sw tag" />有預定事項</span>
      </p>

      {/* 點日期後慢慢展開；收起時保留最後一天的內容，等收合動畫播完 */}
      {lastSel && (
        <div className={`h-day-collapse ${selDay ? 'open' : ''}`} inert={!selDay} ref={detailRef}>
          <div className="h-day-inner">
            <DayDetail key={lastSel} dateKey={lastSel} owners={ownersOf(lastSel)} />
          </div>
        </div>
      )}

      <ToTop />
    </div>
    </>
  )
}

// ---------- 從月曆進來的新增頁：/history/event/日期、/history/record/日期 ----------
const SAVE_FAILED = '手機空間不夠，沒有存成功。有附照片的話，拿掉照片再試一次。'

// sub：標題下面那行（月曆進來是日期，詳細資料進來是寵物名字）
function EntryPage({ title, sub, onClose, label = '關閉，回到紀錄', error, children }) {
  return (
    <div className="history h-sec-page h-entry">
      <PageHead title={title} onClose={onClose} label={label} />
      <div className="h-sec-body">
        <p className="h-entry-date">{sub}</p>
        {children}
        {error && <p className="h-entry-error" role="alert">{error}</p>}
      </div>
    </div>
  )
}

export function NewEvent() {
  const { date } = useParams()
  return isDay(date) ? <EventPage dateKey={date} /> : <Navigate to="/history" replace />
}

function EventPage({ dateKey }) {
  const pets = usePets()
  const [petIdx] = useCurrentPet() // 預設選日常頁正在看的那隻
  const [petId, setPetId] = useState(pets[petIdx].id)
  const pet = pets.find((p) => p.id === petId) ?? pets[0]
  const [ev, setEv] = useState({ time: '', icon: ICONS[0], title: '' })
  const [error, setError] = useState('')
  const close = useClose(`/history?day=${dateKey}`)

  const submit = (e) => {
    e.preventDefault()
    const title = ev.title.trim()
    if (!title) return
    if (saveDay(pet, dateKey, (d) => ({ events: [...(d?.events ?? []), { ...ev, title }] }))) close()
    else setError(SAVE_FAILED)
  }

  return (
    <EntryPage title="新增預定事項" sub={<DateText dateKey={dateKey} />} onClose={close} error={error}>
      <PetPick pets={pets} value={pet.id} onChange={setPetId} />
      <form className="h-form" onSubmit={submit}>
        <h2 className="h-label">選一個圖示</h2>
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
        <h2 className="h-label">時間和事項<small>時間可以不填</small></h2>
        <div className="h-form-row">
          <input type="time" value={ev.time} onChange={(e) => setEv({ ...ev, time: e.target.value })} aria-label="時間" />
          <input value={ev.title} onChange={(e) => setEv({ ...ev, title: e.target.value })} placeholder="要做什麼呢？" aria-label="事項" required />
        </div>
        <FormActions onCancel={close} />
      </form>
    </EntryPage>
  )
}

// 存一筆紀錄（med 有給就是修改那筆用藥）；用藥會一起更新月曆上的提醒。空間不夠時回傳 false
function saveEntry(pet, type, entry, med) {
  const list = readRecords(pet, type)
  const next = med ? list.map((x) => (x.id === med.id ? entry : x)) : type.add(list, entry)
  return store(sk(pet, type.key), next) && (type !== MED || saveData(pet, withReminders(loadData(pet), entry)))
}
function removeMed(pet, med) {
  const rest = readRecords(pet, MED).filter((x) => x.id !== med.id)
  return store(sk(pet, MED.key), rest) && saveData(pet, withoutReminders(loadData(pet), med.id))
}

// 從詳細資料進來的新增／修改頁：/records/health/哪一頁/種類（?med=用藥id 是修改）
export function HealthEntry() {
  const { section, form } = useParams()
  const [petIdx] = useCurrentPet()
  const pets = usePets()
  const [petId] = useState(pets[petIdx].id) // 填到一半有人同步進來也不會換成別隻
  const pet = pets.find((p) => p.id === petId) ?? pets[0]
  const type = RECORD_TYPES.find((t) => t.id === form && t.Form)
  const [params] = useSearchParams()
  const [med] = useState(() => type === MED && readRecords(pet, MED).find((m) => m.id === params.get('med')))
  const [error, setError] = useState('')
  const close = useClose(`/records/health/${section}`)
  if (!type || !SECTIONS.some((s) => s.id === section)) return <Navigate to="/records/health" replace />

  const save = (entry) => (saveEntry(pet, type, entry, med) ? close() : setError(SAVE_FAILED))
  return (
    <EntryPage title={med ? '修改用藥' : type.title} sub={pet.name} onClose={close} label={`關閉，回到${pet.name}的詳細資料`} error={error}>
      <section className="h-step">
        <h2 className="h-label">{type.label}的內容</h2>
        <PetContext.Provider value={pet}>
          {med ? (
            <MedForm med={med} onSave={save} onCancel={close} onDelete={() => (removeMed(pet, med) ? close() : setError(SAVE_FAILED))} />
          ) : (
            <type.Form onSave={save} onCancel={close} />
          )}
        </PetContext.Provider>
      </section>
    </EntryPage>
  )
}

export function NewRecord() {
  const { date } = useParams()
  return isDay(date) ? <RecordPage dateKey={date} /> : <Navigate to="/history" replace />
}

function RecordPage({ dateKey }) {
  const pets = usePets()
  const [petIdx] = useCurrentPet()
  const [params] = useSearchParams()
  const editing = pets.find((p) => p.id === params.get('edit')) // 從月曆點既有的日常小紀錄或用藥進來：只改那一筆
  const [petId, setPetId] = useState((editing ?? pets[petIdx]).id)
  const pet = pets.find((p) => p.id === petId) ?? pets[0]
  const [med] = useState(() => editing && readRecords(editing, MED).find((m) => m.id === params.get('med')))
  const [typeId, setTypeId] = useState(med ? 'med' : 'diary')
  const type = RECORD_TYPES.find((t) => t.id === typeId)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const close = useClose(`/history?day=${dateKey}`)

  const saveRecord = (entry) => {
    if (!saveEntry(pet, type, entry, med)) return setError(SAVE_FAILED)
    // 表單裡把日期改掉的話，回去時改停在那一天
    const day = dayOf(entry) || dateKey
    if (day === dateKey) close()
    else navigate(`/history?day=${day}`, { replace: true })
  }
  const deleteMed = () => (removeMed(pet, med) ? close() : setError(SAVE_FAILED))
  const saveDiary = (diary) => (saveDay(pet, dateKey, () => ({ diary })) ? close() : setError(SAVE_FAILED))

  return (
    <EntryPage title={med ? '修改用藥' : editing ? '修改日常小紀錄' : '新增紀錄'} sub={<DateText dateKey={dateKey} />} onClose={close} error={error}>
      <PetPick pets={editing ? [editing] : pets} value={pet.id} onChange={setPetId} />
      {!editing && (
        <section className="h-step">
          <h2 className="h-label">想記什麼？</h2>
          <div className="h-type-pick" role="radiogroup" aria-label="紀錄種類">
            {RECORD_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={t.id === typeId}
                className={t.id === typeId ? 'on' : ''}
                onClick={() => { setTypeId(t.id); setError('') }}
              >
                <span aria-hidden="true">{t.icon}</span>{t.label}
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="h-step">
        <h2 className="h-label">{type.label}的內容</h2>
        <PetContext.Provider value={pet}>
          {med ? (
            <MedForm med={med} onSave={saveRecord} onCancel={close} onDelete={deleteMed} />
          ) : type.Form ? (
            <type.Form key={type.id} date={dateKey} onSave={saveRecord} onCancel={close} />
          ) : (
            <DiaryForm dateKey={dateKey} onSave={saveDiary} onCancel={close} />
          )}
        </PetContext.Provider>
      </section>
    </EntryPage>
  )
}

// 日常小紀錄一隻寵物一天一篇：已經寫過的會帶出原本的內容接著寫
function DiaryForm({ dateKey, onSave, onCancel }) {
  const pet = usePet()
  const [drafts, setDrafts] = useState({})
  const written = loadData(pet)[dateKey]?.diary ?? ''
  const slot = written ? pet.id : 'new' // 還沒寫過的共用同一份草稿，寫到一半換寵物時文字會留著
  const text = drafts[slot] ?? written
  const submit = (e) => {
    e.preventDefault()
    if (text.trim() || written) onSave(text.trim())
  }
  return (
    <form className="h-form" onSubmit={submit}>
      <textarea
        rows={8}
        value={text}
        onChange={(e) => setDrafts({ ...drafts, [slot]: e.target.value })}
        placeholder={`今天的 ${pet.name} ……`}
        aria-label={`${pet.name}的日常小紀錄`}
        required={!written}
      />
      {written && <p className="h-form-hint">{pet.name}這天已經寫過了，可以接著寫或修改；全部清空再儲存就會刪除。</p>}
      <FormActions onCancel={onCancel} />
    </form>
  )
}

// 詳細資料：在日常頁點寵物名字進來。沒有 section 是選單，有 section 是其中一頁
export function PetHealth() {
  const [petIdx] = useCurrentPet()
  const pet = usePets()[petIdx]
  const { section } = useParams()
  const current = [...SECTIONS, REPORT].find((s) => s.id === section)
  if (section && !current) return <Navigate to="/records/health" replace />
  return (
    <PetContext.Provider value={pet}>
      {current ? <HealthSection key={`${pet.id}-${section}`} section={current} /> : <HealthMenu />}
    </PetContext.Provider>
  )
}

// 關閉：從上一層點進來就退回去；直接開網址的話改去 parent
function useClose(parent) {
  const navigate = useNavigate()
  const inApp = useLocation().state?.inApp
  // 進來和離開都從最上面開始看
  useEffect(() => {
    window.scrollTo(0, 0)
    return () => window.scrollTo(0, 0)
  }, [])
  return () => (inApp ? navigate(-1) : navigate(parent, { replace: true }))
}

function HealthMenu() {
  const pet = usePet()
  const close = useClose('/records')
  useEffect(() => {
    lastScroll = null
  }, [])
  return (
    <div className="history h-sec-page h-menu-page">
      <PageHead title={[pet.name, pet.breed, ageShort(pet.birthday)].filter(Boolean).join(' · ')} onClose={close} label="關閉，回到日常" />
      <nav className="h-menu" aria-label={`${pet.name}的詳細資料`}>
        {SECTIONS.map((s) => (
          <Link key={s.id} to={`/records/health/${s.id}`} state={{ inApp: true }}>
            <span>{s.title}</span>
            <span className="h-menu-arrow" aria-hidden="true">›</span>
          </Link>
        ))}
      </nav>
      <div className="h-menu-tiles">
        <Link to={`/settings?pet=${pet.id}`} state={{ inApp: true }}><span aria-hidden="true">⚙️</span>寵物設定</Link>
        <Link to="/records/health/report" state={{ inApp: true }}><span aria-hidden="true">📊</span>當月匯表</Link>
      </div>
      <PetArt show={['cat','dog']}face className="s-art"/>
    </div>
  )
}

function HealthSection({ section }) {
  const pet = usePet()
  const close = useClose('/records/health')
  useEffect(() => {
    if (lastScroll?.path === location.pathname) window.scrollTo(0, lastScroll.y)
  }, [])
  const reminders = useReminders(pet)
  return (
    <div className="history h-sec-page h-detail-page">
      <PageHead title={section.title} onClose={close} label={`關閉，回到${pet.name}的詳細資料`} />
      <div className="h-sec-body">
        {section.body({ pet, ...reminders })}
      </div>
      <ToTop />
    </div>
  )
}
