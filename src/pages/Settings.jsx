import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import PetArt from '../components/PetArt.jsx'
import { MAX_MEALS, addPet, getPets, updatePet, usePets } from '../petStore.js'
import { createInvite, deletePet, importPet, isShared, joinHome, leaveHome, lookupInvite, syncNow, useSyncState } from '../petSync.js'
import { getNickname, setNickname } from '../profile.js'
import Sheet from '../components/Sheet.jsx'
import './Settings.css'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// 執行會連線的動作：處理中不能重複按，失敗時顯示原因
function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(err instanceof TypeError ? '連不上網路，請檢查連線後再試' : err.message)
    }
    setBusy(false)
  }
  return { busy, error, run }
}

// 照片裁成正方形並縮小，才存得下也方便同步
async function squarePhoto(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const c = document.createElement('canvas')
    c.width = c.height = 240
    c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 240, 240)
    return c.toDataURL('image/jpeg', 0.82)
  } finally {
    URL.revokeObjectURL(url)
  }
}

// 膠囊切換（左右兩個選項）
function Tabs({ options, value, onChange }) {
  return (
    <div className="s-tabs" role="tablist">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="tab" aria-selected={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

function CodeForm({ label, hint, submitText, action, onSubmit }) {
  const [code, setCode] = useState('')
  return (
    <form
      className="s-code-form"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(code)
      }}
    >
      <label className="s-big" htmlFor="s-code">{label}</label>
      <input
        id="s-code"
        className="s-code-input"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
        placeholder="------"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
      />
      <p className="s-hint">{hint}</p>
      {action.error && <p className="s-error" role="alert">{action.error}</p>}
      <button type="submit" className="s-ok" disabled={code.length < 6 || action.busy}>{action.busy ? '處理中…' : submitText}</button>
    </form>
  )
}

// ---------- 飼主 ----------
function ShareCode() {
  const action = useAction()
  const [invite, setInvite] = useState(null)
  if (!invite) {
    return (
      <div className="s-center">
        <p className="s-big">共用碼</p>
        <p className="s-hint">產生共用碼給家人，對方輸入後，你們的寵物資料和每天的紀錄會自動同步。</p>
        {action.error && <p className="s-error" role="alert">{action.error}</p>}
        <button type="button" className="s-ok" disabled={action.busy} onClick={() => action.run(async () => setInvite(await createInvite()))}>
          {action.busy ? '產生中…' : '產生共用碼'}
        </button>
      </div>
    )
  }
  const until = new Date(invite.expires).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
  return (
    <div className="s-center">
      <p className="s-big">共用碼</p>
      <p className="s-code">{invite.code}</p>
      <p className="s-hint">請共用人打開 App ＞ 點「設定」＞<br />點「新增共同飼主」＞ 點「合併他人資料」＞ 輸入共用碼</p>
      <p className="s-note">{until} 前有效。拿到共用碼的人可以看到並修改你所有的寵物資料，請只給信任的人。</p>
    </div>
  )
}

function JoinHome({ onDone }) {
  const pets = usePets()
  const action = useAction()
  const [found, setFound] = useState(null)
  if (!found) {
    return (
      <CodeForm
        label="請輸入共用碼"
        hint={<>請共用人打開 App ＞ 點「設定」＞<br />點「新增共同飼主」＞ 點「共享寵物資料」＞ 查看共用碼</>}
        submitText="確定"
        action={action}
        onSubmit={(code) => action.run(async () => setFound(await lookupInvite(code)))}
      />
    )
  }
  return (
    <div className="s-center">
      <p className="s-big">和「{found.owners.join('、')}」合併？</p>
      <ul className="s-merge">
        <li>對方的寵物：{found.pets.join('、') || '（沒有）'}</li>
        <li>你的寵物：{pets.map((p) => p.name).join('、') || '（沒有）'}</li>
      </ul>
      <p className="s-hint">合併後，以上寵物會同時出現在兩邊，任何一方的修改或刪除都會同步給對方。</p>
      {action.error && <p className="s-error" role="alert">{action.error}</p>}
      <button
        type="button"
        className="s-ok"
        disabled={action.busy}
        onClick={() => action.run(async () => {
          await joinHome(found.id)
          onDone(`已和「${found.owners.join('、')}」成為共同飼主`)
        })}
      >
        {action.busy ? '合併中…' : '確定合併'}
      </button>
      <button type="button" className="s-text-btn" disabled={action.busy} onClick={() => setFound(null)}>返回</button>
    </div>
  )
}

function AddOwner({ onClose, onDone }) {
  const [tab, setTab] = useState('share')
  return (
    <Sheet className="s-sheet" label="新增共同飼主" onClose={onClose}>
      <Tabs options={[['share', '共享寵物資料'], ['join', '合併他人資料']]} value={tab} onChange={setTab} />
      {tab === 'share' ? <ShareCode /> : <JoinHome onDone={onDone} />}
    </Sheet>
  )
}

function OwnerSheet({ shared, onClose, onDone }) {
  const [name, setName] = useState(getNickname)
  const [asking, setAsking] = useState(false)
  const action = useAction()
  const save = (e) => {
    e.preventDefault()
    setNickname(name)
    onDone('已儲存')
  }
  return (
    <Sheet className="s-sheet" label="飼主資料" onClose={onClose}>
      <form className="s-form" onSubmit={save}>
        <label className="s-field">
          <span>名稱</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} required />
        </label>
        <button type="submit" className="s-ok" disabled={!name.trim()}>儲存</button>
      </form>
      {shared && (
        <div className="s-danger">
          {asking ? (
            <>
              <p>停止後雙方各保留一份寵物資料，之後的紀錄不再同步。確定嗎？</p>
              {action.error && <p className="s-error" role="alert">{action.error}</p>}
              <div className="s-row-btns">
                <button type="button" className="s-text-btn" onClick={() => setAsking(false)} disabled={action.busy}>取消</button>
                <button
                  type="button"
                  className="s-delete solid"
                  disabled={action.busy}
                  onClick={() => action.run(async () => {
                    await leaveHome()
                    onDone('已停止共享')
                  })}
                >
                  {action.busy ? '處理中…' : '確定停止'}
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="s-delete" onClick={() => setAsking(true)}>停止共享</button>
          )}
        </div>
      )}
    </Sheet>
  )
}

// ---------- 寵物 ----------
const EMPTY = { name: '', species: 'cat', breed: '', birthday: '', meals: 2, photo: null, sex: '', neutered: '', weight: '', note: '' }

function Choice({ label, options, value, onChange }) {
  return (
    <div className="s-field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="s-choice">
        {options.map(([v, text]) => (
          <button key={v} type="button" className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
        ))}
      </div>
    </div>
  )
}

// isNew：新增寵物時，性別和結紮也是必填；修改舊資料時維持選填，之前沒填過的寵物才不會卡住不能存
function PetForm({ initial, submitText, onSubmit, isNew = false }) {
  const [f, setF] = useState({ ...EMPTY, ...initial })
  const [error, setError] = useState('')
  const set = (patch) => setF((p) => ({ ...p, ...patch }))
  const pickPhoto = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      set({ photo: await squarePhoto(file) })
      setError('')
    } catch {
      setError('這張照片讀不到，請換一張')
    }
  }
  const submit = (e) => {
    e.preventDefault()
    const info = { ...f, name: f.name.trim(), breed: f.breed.trim(), note: f.note.trim() }
    if (!info.name || !info.breed) return setError('請填寫名字和品種')
    const missing = isNew ? [!info.sex && '性別', !info.neutered && '結紮'].filter(Boolean) : []
    if (missing.length) return setError(`請選擇${missing.join('和')}`)
    if (!onSubmit(info)) setError('手機的儲存空間不足，沒辦法儲存')
  }
  // 必填時點了只能換，不能取消
  const pick = (key, v) => {
    set({ [key]: !isNew && v === f[key] ? '' : v })
    setError('')
  }
  const sexAndNeutered = (
    <>
      <Choice label="性別" options={[['male', '公'], ['female', '母']]} value={f.sex} onChange={(v) => pick('sex', v)} />
      <Choice label="結紮" options={[['yes', '已結紮'], ['no', '未結紮']]} value={f.neutered} onChange={(v) => pick('neutered', v)} />
    </>
  )
  return (
    <form className="s-form" onSubmit={submit}>
      <p className="s-group">必填</p>
      <label className="s-field"><span>名字</span><input value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={20} required /></label>
      <Choice label="種類" options={[['cat', '貓'], ['dog', '狗']]} value={f.species} onChange={(species) => set({ species })} />
      <label className="s-field">
        <span>品種</span>
        <input value={f.breed} onChange={(e) => set({ breed: e.target.value })} placeholder={f.species === 'dog' ? '例如：薩摩耶犬' : '例如：波斯貓'} maxLength={20} required />
      </label>
      <label className="s-field"><span>生日</span><input type="date" value={f.birthday} onChange={(e) => set({ birthday: e.target.value })} min="1990-01-01" max={today()} required /></label>
      <Choice label="一天吃幾餐" options={Array.from({ length: MAX_MEALS }, (_, i) => [i + 1, i + 1])} value={f.meals} onChange={(meals) => set({ meals })} />
      {isNew && sexAndNeutered}

      <p className="s-group optional">非必填</p>
      <div className="s-field">
        <span>照片</span>
        <label className="s-photo">
          {f.photo ? <img src={f.photo} alt="寵物照片" /> : '＋'}
          <input type="file" accept="image/*" onChange={pickPhoto} aria-label="選擇照片" />
        </label>
        {f.photo && <button type="button" className="s-text-btn" onClick={() => set({ photo: null })}>移除</button>}
      </div>
      {!isNew && sexAndNeutered}
      <label className="s-field">
        <span>體重（kg）</span>
        <input inputMode="decimal" value={f.weight} onChange={(e) => set({ weight: e.target.value.replace(/[^\d.]/g, '').slice(0, 6) })} />
      </label>
      <label className="s-field tall">
        <span>過敏、慢性病或其他備註</span>
        <textarea rows={3} value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="例如：對雞肉過敏" maxLength={300} />
      </label>
      {error && <p className="s-error" role="alert">{error}</p>}
      <button type="submit" className="s-ok">{submitText}</button>
    </form>
  )
}

function AddPet({ onClose, onDone }) {
  const [tab, setTab] = useState('new')
  const action = useAction()
  return (
    <Sheet className="s-sheet" label="新增寵物" onClose={onClose}>
      <Tabs options={[['new', '領養新寵物'], ['import', '從他人過繼']]} value={tab} onChange={setTab} />
      {tab === 'new' ? (
        <PetForm
          isNew
          submitText="確定"
          onSubmit={(info) => {
            const pet = addPet(info)
            if (pet) onDone(`已新增 ${pet.name}`)
            return Boolean(pet)
          }}
        />
      ) : (
        <CodeForm
          label="請輸入寵物 ID"
          hint={<>請原飼主打開 App ＞ 點「設定」＞ 查看寵物 ID<br />會複製一份寵物資料和紀錄給你，之後各自獨立、不會同步</>}
          submitText="確定"
          action={action}
          onSubmit={(code) => action.run(async () => {
            const pet = await importPet(code)
            onDone(`已匯入 ${pet.name}`)
          })}
        />
      )}
    </Sheet>
  )
}

function PetDetail({ pet, shared, backClose, onClose, onDone }) {
  const [asking, setAsking] = useState(false)
  return (
    <Sheet className="s-sheet" label={pet.name} onClose={onClose} backClose={backClose}>
      <p className="s-pet-id">寵物 ID <b>#{pet.code}</b></p>
      <p className="s-note center">把 ID 給別人，對方就能匯入一份 {pet.name} 的資料和紀錄。</p>
      <PetForm
        initial={pet}
        submitText="儲存"
        onSubmit={(info) => {
          const ok = updatePet(pet.id, info)
          if (ok) onDone('已儲存')
          return ok
        }}
      />
      <div className="s-danger">
        {asking ? (
          <>
            <p>
              確定刪除 {pet.name}？所有日常紀錄、病史和諮詢對話都會一起刪除，無法復原。
              {shared && <b>共同飼主那邊也會一起刪除。</b>}
            </p>
            <div className="s-row-btns">
              <button type="button" className="s-text-btn" onClick={() => setAsking(false)}>取消</button>
              <button
                type="button"
                className="s-delete solid"
                onClick={() => {
                  deletePet(pet)
                  onDone(`已刪除 ${pet.name}`)
                }}
              >
                確定刪除
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="s-delete" onClick={() => setAsking(true)}>刪除寵物資料</button>
        )}
      </div>
    </Sheet>
  )
}

// ---------- 設定頁 ----------
function SyncStatus({ sync, shared }) {
  // 沒有共同飼主時平常不顯示；雲端還沒設定資料庫的提示也不顯示（真的去用共用碼時，那一頁會說明）
  const error = !shared && sync.error.includes('還沒有設定同步用的資料庫') ? '' : sync.error
  const text = error || (shared ? (sync.busy ? '同步中…' : sync.syncedAt ? '已和共同飼主同步' : '') : '')
  if (!text) return null
  return (
    <p className={`s-sync ${error ? 'bad' : ''}`} role="status">
      {text}
      {error && !sync.busy && <button type="button" onClick={() => syncNow().catch(() => {})}>重試</button>}
    </p>
  )
}

export default function Settings() {
  const pets = usePets()
  const sync = useSyncState()
  // 從詳細資料的「寵物設定」進來（?pet=）：直接打開那隻寵物
  const [params, setParams] = useSearchParams()
  const fromPet = params.get('pet')
  const inApp = useLocation().state?.inApp
  const navigate = useNavigate()
  const [open, setOpen] = useState(() => pets.find((p) => p.id === fromPet) ?? null) // 'owner' | 'add-owner' | 'add-pet' | 寵物物件
  const [done, setDone] = useState('')
  const shared = isShared(sync.home)
  const show = (what) => {
    setDone('')
    setOpen(what)
  }
  // 關掉視窗後把改動同步出去
  const close = (message = '') => {
    setDone(message)
    setOpen(null)
    syncNow({ quiet: true }).catch(() => {})
    if (!fromPet) return
    // 回到原本的詳細資料；寵物剛被刪掉的話就留在設定頁
    if (inApp && getPets().some((p) => p.id === fromPet)) navigate(-1)
    else setParams({}, { replace: true })
  }
  const sheet = { onClose: () => close(), onDone: close }

  return (
    <div className="settings">
      {done && <p className="s-done" role="status">{done}</p>}

      <h2 className="s-heading">飼主資料</h2>
      <div className="s-card">
        <button type="button" className="s-row" onClick={() => show('owner')}>
          <span className="s-name">{getNickname()}</span>
          {shared && <span className="s-tag">我</span>}
          <span className="s-arrow" aria-hidden="true">›</span>
        </button>
        {Object.entries(sync.home.others).map(([id, o]) => (
          <p key={id} className="s-row">
            <span className="s-name">{String(o?.name ?? '')}</span>
            <span className="s-tag blue">共同飼主</span>
          </p>
        ))}
        <button type="button" className="s-row s-add" onClick={() => show('add-owner')}>＋ 新增共同飼主</button>
      </div>

      <h2 className="s-heading yellow">寵物資料</h2>
      <div className="s-card">
        {pets.map((p) => (
          <button key={p.id} type="button" className="s-row" onClick={() => show(p)}>
            <span className="s-name">{p.name}<small> / {p.breed}</small></span>
            <span className="s-id">#{p.code}</span>
            <span className="s-arrow" aria-hidden="true">›</span>
          </button>
        ))}
        <button type="button" className="s-row s-add" onClick={() => show('add-pet')}>＋ 新增寵物</button>
      </div>
      <SyncStatus sync={sync} shared={shared} />
      <PetArt show={['dog']} face className="s-art" />

      {open === 'owner' && <OwnerSheet shared={shared} {...sheet} />}
      {open === 'add-owner' && <AddOwner {...sheet} />}
      {open === 'add-pet' && <AddPet {...sheet} />}
      {open?.id && <PetDetail pet={open} shared={shared} backClose={!fromPet} {...sheet} />}
    </div>
  )
}
