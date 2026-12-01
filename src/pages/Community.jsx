import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PETS, useCurrentPet } from '../petStore.js'
import { FEED, MY_SEED, SUGGEST_TAGS, TAG_DB } from './communityData.js'
import { deleteMyPost, loadLikes, loadMyPosts, saveLikes, saveMyPost } from '../communityStore.js'
import { getNickname } from '../profile.js'
import './Community.css'

const TABS = ['探索社群', '我的貼文']
const MAX_FILES = 5 // 每篇最多 5 張
const MAX_VIDEO_MB = 60
const HIDDEN_KEY = 'meow-community-hidden-seeds'

// 日期用民國年：2026-12-01 → 115/12/1
function rocDate(iso) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return `${y - 1911}/${m}/${d}`
}

// 自己的貼文顯示設定頁的暱稱
const nickOf = (post) => post.nick ?? getNickname()

// ---------- 一張照片／影片（檔案還沒放進資料夾時顯示粉彩佔位圖） ----------
function Media({ item, full = false }) {
  const [broken, setBroken] = useState(false)
  if (broken || !item.src) {
    return (
      <span className={`cm-ph ${full ? 'full' : ''}`} aria-label="照片準備中">
        <span aria-hidden="true">{item.emoji ?? '🐾'}</span>
      </span>
    )
  }
  const cls = full ? 'cm-media-el contain' : 'cm-media-el'
  return item.type === 'video' ? (
    <video className={cls} src={item.src} muted autoPlay loop playsInline controls={full} preload="metadata" onError={() => setBroken(true)} />
  ) : (
    <img className={cls} src={item.src} alt="" loading="lazy" onError={() => setBroken(true)} />
  )
}

function Heart({ on }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={on ? 'on' : ''}>
      <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.2 0 3.6 1.3 5.2 3.2 1.6-1.9 3-3.2 5.2-3.2 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z" />
    </svg>
  )
}

// ---------- 照片排版：1 張整張、2 張左右、3 張上一下二、4 張上下各二、5 張上二下三 ----------
function Gallery({ post, onOpen }) {
  const n = Math.min(post.media.length, MAX_FILES)
  return (
    <div className={`cm-gallery n${n}`} style={n === 1 ? { aspectRatio: post.ratio ?? 1 } : undefined}>
      {post.media.slice(0, MAX_FILES).map((m, i) => (
        <button key={i} type="button" className="cm-cell" onClick={() => onOpen(post, i)} aria-label={`放大第 ${i + 1} 張`}>
          <Media item={m} />
          {m.type === 'video' && <span className="cm-play" aria-hidden="true">▶</span>}
        </button>
      ))}
    </div>
  )
}

// ---------- 一則貼文：上方暱稱＋日期、中間照片、下方愛心數＋hashtag ----------
function PostCard({ post, liked, onLike, onOpen }) {
  const count = post.likes + (liked ? 1 : 0)
  return (
    <article className="cm-post">
      <header className="cm-post-head">
        <span className="cm-nick">{nickOf(post)}</span>
        <time className="cm-date" dateTime={post.date}>{rocDate(post.date)}</time>
      </header>
      <Gallery post={post} onOpen={onOpen} />
      <footer className="cm-post-foot">
        {onLike ? (
          <button type="button" className={`cm-like ${liked ? 'on' : ''}`} onClick={() => onLike(post.id)} aria-pressed={liked} aria-label={`${liked ? '取消喜歡' : '喜歡'}，目前 ${count} 個愛心`}>
            <Heart on={liked} />
            <span>{count}</span>
          </button>
        ) : (
          // 自己的貼文只顯示被按了幾個愛心
          <span className={`cm-like ${count > 0 ? 'on' : ''}`} aria-label={`${count} 個愛心`}>
            <Heart on={count > 0} />
            <span>{count}</span>
          </span>
        )}
        {post.tags.map((t) => (
          <span key={t} className="cm-tag">{t}</span>
        ))}
      </footer>
    </article>
  )
}

// ---------- 浮在畫面上的視窗 ----------
const always = () => true
function useModalBehavior(onClose, isTop = always) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && isTop() && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose, isTop])
}

const noLightbox = () => !document.querySelector('.cm-lightbox')

function Modal({ label, onClose, children, className = '' }) {
  // 上面還開著放大圖時，Esc 先關放大圖
  useModalBehavior(onClose, noLightbox)
  return createPortal(
    <div className="cm-backdrop" onClick={onClose}>
      <div className={`cm-modal ${className}`} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="cm-close" onClick={onClose} aria-label="關閉">✕</button>
        {children}
      </div>
    </div>,
    document.body,
  )
}

// ---------- 放大看照片：左右箭頭（或左右滑）切換同一篇的照片／影片 ----------
function Lightbox({ post, start, onClose, onDelete }) {
  const [i, setI] = useState(start)
  const n = post.media.length
  const go = useCallback((d) => setI((v) => (v + d + n) % n), [n])
  useModalBehavior(onClose)

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go])

  const touch = useRef(null)
  const onTouchStart = (e) => {
    touch.current = e.target.closest('video') ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  const onTouchEnd = (e) => {
    const s = touch.current
    touch.current = null
    if (!s || n < 2) return
    const dx = e.changedTouches[0].clientX - s.x
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.changedTouches[0].clientY - s.y)) go(dx < 0 ? 1 : -1)
  }

  return createPortal(
    <div className="cm-lightbox" role="dialog" aria-modal="true" aria-label="放大的照片" onClick={onClose} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <button type="button" className="cm-lb-close" onClick={onClose} aria-label="關閉">✕</button>
      <div className="cm-lb-stage" onClick={(e) => e.stopPropagation()}>
        <Media key={i} item={post.media[i]} full />
      </div>
      {n > 1 && (
        <>
          <button type="button" className="cm-lb-arrow left" onClick={(e) => { e.stopPropagation(); go(-1) }} aria-label="上一張">‹</button>
          <button type="button" className="cm-lb-arrow right" onClick={(e) => { e.stopPropagation(); go(1) }} aria-label="下一張">›</button>
        </>
      )}
      <div className="cm-lb-info" onClick={(e) => e.stopPropagation()}>
        <div>
          <p className="cm-lb-nick">
            {nickOf(post)} <span>{rocDate(post.date)}</span>
          </p>
          <p className="cm-lb-tags">{post.tags.join(' ')}</p>
        </div>
        <div className="cm-lb-right">
          {n > 1 && <span className="cm-lb-count">{i + 1} / {n}</span>}
          {onDelete && <button type="button" className="cm-del" onClick={() => onDelete(post)}>刪除</button>}
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ---------- 喜歡的內容：雙軌，依按愛心的時間由新到舊 ----------
// 第 1、3、5… 篇放左軌，第 2、4、6… 篇放右軌（左右左右的順序），每軌各自往下接，不會留空隙
function LikedSheet({ likes, onLike, onOpen, onClose }) {
  const list = FEED.filter((p) => likes.has(p.id)).sort((a, b) => Number(likes.get(b.id)) - Number(likes.get(a.id)))
  const cols = [list.filter((_, i) => i % 2 === 0), list.filter((_, i) => i % 2 === 1)]
  return (
    <Modal label="喜歡的內容" onClose={onClose} className="cm-liked">
      <h2 className="cm-modal-title">
        <Heart on /> 喜歡的內容
      </h2>
      {list.length === 0 ? (
        <p className="cm-empty">還沒有按過愛心～看到喜歡的貼文，點下方的 ♡ 就會收進這裡。</p>
      ) : (
        <div className="cm-masonry">
          {cols.map((col, ci) => (
            <div key={ci} className="cm-col">
              {col.map((p) => (
                <PostCard key={p.id} post={p} liked onLike={onLike} onOpen={onOpen} />
              ))}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

// ---------- 上傳新貼文：照片／影片最多 5 個（上二下三），hashtag 只能從標籤庫選 ----------
const MAX_TAGS = 10

function Composer({ species, onPost, onClose }) {
  const [mode, setMode] = useState('image') // 點格子時開啟照片或影片
  const [items, setItems] = useState([]) // [{ file, url, type }]，依序填進五個格子
  const [tags, setTags] = useState([])
  const [suggested, setSuggested] = useState([])
  const [analyzing, setAnalyzing] = useState(false)
  const [query, setQuery] = useState('')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  const inputRef = useRef(null)
  const timer = useRef(0)
  const itemsRef = useRef(items)
  useEffect(() => {
    itemsRef.current = items
  }, [items])
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      itemsRef.current.forEach((f) => URL.revokeObjectURL(f.url))
    },
    [],
  )

  // 假的「偵測照片內容」：第一個檔案加進來後，稍等一下再給推薦標籤
  const analyze = (hasVideo) => {
    setAnalyzing(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      setSuggested([...SUGGEST_TAGS[species], ...(hasVideo ? ['#影片日常'] : [])])
      setAnalyzing(false)
    }, 900)
  }

  const pick = (e) => {
    const chosen = [...(e.target.files || [])]
    e.target.value = ''
    const ok = []
    for (const f of chosen) {
      const type = f.type.startsWith('video/') ? 'video' : f.type.startsWith('image/') ? 'image' : null
      if (!type) continue
      if (type === 'video' && f.size > MAX_VIDEO_MB * 1024 * 1024) {
        setErr(`影片太大了，請選 ${MAX_VIDEO_MB} MB 以內的影片`)
        continue
      }
      ok.push({ file: f, url: URL.createObjectURL(f), type })
    }
    const room = MAX_FILES - items.length
    if (ok.length > room) setErr(`每篇最多 ${MAX_FILES} 個，多的沒有加進來`)
    else if (ok.length) setErr('')
    ok.slice(room).forEach((f) => URL.revokeObjectURL(f.url))
    const added = ok.slice(0, room)
    if (!added.length) return
    const next = [...items, ...added]
    if (!items.length) analyze(next.some((f) => f.type === 'video'))
    setItems(next)
  }

  const removeAt = (i) => {
    URL.revokeObjectURL(items[i].url)
    const next = items.filter((_, j) => j !== i)
    setItems(next)
    if (!next.length) {
      clearTimeout(timer.current)
      setAnalyzing(false)
      setSuggested([])
    }
  }

  // 用最新的已選清單計算（連續快速點也不會漏掉）
  const toggleTag = (t) => {
    setTags((prev) => {
      if (prev.includes(t)) return prev.filter((x) => x !== t)
      if (prev.length >= MAX_TAGS) {
        setErr(`標籤最多 ${MAX_TAGS} 個`)
        return prev
      }
      setErr('')
      return [...prev, t]
    })
  }

  const q = query.replace(/^#/, '').trim()
  const results = q ? TAG_DB.filter((t) => t.includes(q)).slice(0, 16) : []

  const submit = async (e) => {
    e.preventDefault()
    if (!items.length) return
    setSaving(true)
    try {
      await onPost({ files: items.map((f) => f.file), tags })
    } catch {
      setErr('存不下這些檔案，換小一點的試試看')
      setSaving(false)
    }
  }

  // 膠囊狀標籤：點了會亮起來、加進這篇貼文
  const chip = (t) => (
    <button key={t} type="button" className={`cm-chip ${tags.includes(t) ? 'on' : ''}`} onClick={() => toggleTag(t)} aria-pressed={tags.includes(t)}>
      {tags.includes(t) && <span aria-hidden="true">✓ </span>}
      {t}
    </button>
  )

  return (
    <Modal label="上傳新貼文" onClose={onClose} className="cm-composer">
      <form onSubmit={submit}>
        <h2 className="cm-up-title">上傳</h2>

        {/* 照片｜影片 */}
        <div className="cm-seg" role="radiogroup" aria-label="要新增照片還是影片">
          {[
            ['image', '照片'],
            ['video', '影片'],
          ].map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={mode === v} className={mode === v ? 'on' : ''} onClick={() => setMode(v)}>
              {label}
            </button>
          ))}
        </div>

        {/* 五個格子：上二下三 */}
        <div className="cm-slots">
          {Array.from({ length: MAX_FILES }, (_, i) => {
            const it = items[i]
            return it ? (
              <div key={it.url} className="cm-slot filled">
                {it.type === 'video' ? <video src={it.url} muted playsInline /> : <img src={it.url} alt={`第 ${i + 1} 張`} />}
                {it.type === 'video' && <span className="cm-play" aria-hidden="true">▶</span>}
                <button type="button" className="cm-slot-del" onClick={() => removeAt(i)} aria-label={`移除第 ${i + 1} 個`}>×</button>
              </div>
            ) : (
              <button key={`empty-${i}`} type="button" className="cm-slot" onClick={() => inputRef.current?.click()}>
                <b aria-hidden="true">＋</b>
                <span>點擊新增{mode === 'video' ? '影片' : '照片'}</span>
              </button>
            )
          })}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={mode === 'video' ? 'video/*' : 'image/*'}
          multiple={mode === 'image'}
          hidden
          onChange={pick}
        />

        {/* 已選的標籤 */}
        <div className="cm-tag-sec">
          <p className="cm-tag-label">
            標籤選擇 <small>{tags.length}/{MAX_TAGS}</small>
          </p>
          {tags.length ? (
            <div className="cm-chips">
              {tags.map(chip)}
            </div>
          ) : (
            <p className="cm-hint">從下方推薦或搜尋點選標籤</p>
          )}
        </div>

        {/* 自動推薦 */}
        <div className="cm-tag-sec">
          <p className="cm-tag-label">自動推薦 Hashtag 標籤</p>
          {analyzing ? (
            <p className="cm-hint">🔍 正在分析照片內容…</p>
          ) : suggested.length ? (
            <div className="cm-chips">
              {suggested.map(chip)}
            </div>
          ) : (
            <p className="cm-hint">新增照片或影片後，會依內容自動推薦標籤</p>
          )}
        </div>

        {/* 搜尋標籤庫 */}
        <div className="cm-tag-sec">
          <label className="cm-tag-label" htmlFor="cm-tag-search">Hashtag 標籤搜尋</label>
          <input id="cm-tag-search" className="cm-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="請輸入關鍵字" autoComplete="off" />
          {q && (
            results.length ? (
              <div className="cm-chips">
                {results.map(chip)}
              </div>
            ) : (
              <p className="cm-hint">標籤庫裡沒有「{q}」相關的標籤</p>
            )
          )}
        </div>

        {err && <p className="cm-err" role="alert">{err}</p>}
        <button type="submit" className="cm-btn cm-submit" disabled={!items.length || saving}>
          {saving ? '上傳中…' : '確認上傳'}
        </button>
      </form>
    </Modal>
  )
}

// IndexedDB 存的貼文 → 畫面用的格式（舊版只有一個 blob 也能讀）
function fromStored(p) {
  const files = p.files ?? [{ blob: p.blob, type: p.type }]
  return {
    id: p.id,
    pet: p.pet,
    tags: p.tags ?? [],
    likes: p.likes ?? 0,
    date: p.createdAt,
    mine: true,
    media: files.map((f) => ({ src: URL.createObjectURL(f.blob), type: f.type?.startsWith('video') ? 'video' : 'image' })),
  }
}

export default function Community() {
  const [petIdx] = useCurrentPet() // 自動推薦標籤的示範：依目前選的寵物是貓或狗
  const [tab, setTab] = useState(0)
  const [likes, setLikes] = useState(loadLikes)
  const [lightbox, setLightbox] = useState(null) // { post, index }
  const [showLiked, setShowLiked] = useState(false)
  const [composing, setComposing] = useState(false)
  const [mine, setMine] = useState([])

  // 讀取自己發布過的貼文
  useEffect(() => {
    let alive = true
    loadMyPosts().then((list) => alive && setMine(list.map(fromStored)))
    return () => {
      alive = false
    }
  }, [])
  const mineRef = useRef(mine)
  useEffect(() => {
    mineRef.current = mine
  }, [mine])
  useEffect(() => () => mineRef.current.forEach((p) => p.media.forEach((m) => URL.revokeObjectURL(m.src))), [])

  // 一開始就有的示範貼文也可以刪：記住刪掉了哪幾篇
  const [hiddenSeeds, setHiddenSeeds] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(HIDDEN_KEY)) ?? []
    } catch {
      return []
    }
  })
  // 我的貼文：依上傳時間由新到舊，第 1、3、5… 篇放左軌，第 2、4、6… 篇放右軌
  const myColumns = useMemo(() => {
    const list = [...mine, ...MY_SEED.filter((p) => !hiddenSeeds.includes(p.id)).map((p) => ({ ...p, mine: true, seed: true }))].sort(
      (a, b) => b.date.localeCompare(a.date),
    )
    return [list.filter((_, i) => i % 2 === 0), list.filter((_, i) => i % 2 === 1)]
  }, [mine, hiddenSeeds])

  const toggleLike = useCallback((id) => {
    setLikes((prev) => {
      const next = new Map(prev)
      if (next.has(id)) next.delete(id)
      else next.set(id, Date.now())
      saveLikes(next)
      return next
    })
  }, [])

  const openLightbox = useCallback((post, index) => setLightbox({ post, index }), [])
  const closeLightbox = useCallback(() => setLightbox(null), [])
  const closeLiked = useCallback(() => setShowLiked(false), [])
  const closeComposer = useCallback(() => setComposing(false), [])

  // 上傳時間自動用現在的時間
  const post = async ({ files, tags }) => {
    const entry = {
      id: `u${Date.now()}`,
      files: files.map((f) => ({ blob: f, type: f.type })),
      tags,
      likes: 0,
      createdAt: new Date().toISOString(),
    }
    await saveMyPost(entry)
    setMine((list) => [fromStored(entry), ...list])
    setComposing(false)
    setTab(1)
  }

  const remove = async (p) => {
    if (!window.confirm('確定要刪除這篇貼文嗎？')) return
    if (p.seed) {
      const next = [...hiddenSeeds, p.id]
      setHiddenSeeds(next)
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify(next))
      } catch {
        /* 存不了就算了 */
      }
    } else {
      await deleteMyPost(p.id).catch(() => {})
      p.media.forEach((m) => URL.revokeObjectURL(m.src))
      setMine((list) => list.filter((x) => x.id !== p.id))
    }
    setLightbox(null)
  }

  // 左右滑切換「探索社群／我的貼文」
  const touch = useRef(null)
  const onTouchStart = (e) => {
    touch.current = null
    // 彈出視窗裡滑動不算（視窗用 portal 放在 body，但 React 事件還是會冒泡到這裡）
    if (e.touches.length !== 1 || e.target.closest?.('input, textarea, video[controls], .cm-backdrop, .cm-lightbox')) return
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now() }
  }
  const onTouchEnd = (e) => {
    const s = touch.current
    touch.current = null
    if (!s) return
    const dx = e.changedTouches[0].clientX - s.x
    const dy = e.changedTouches[0].clientY - s.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6 || Date.now() - s.at > 700) return
    setTab((t) => Math.max(0, Math.min(TABS.length - 1, t + (dx < 0 ? 1 : -1))))
  }

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [tab])

  // 探索社群：左右兩軌，每篇放進目前比較短的那一軌
  const columns = useMemo(() => {
    const cols = [[], []]
    const h = [0, 0]
    for (const p of FEED) {
      const c = h[0] <= h[1] ? 0 : 1
      cols[c].push(p)
      h[c] += (p.media.length === 1 ? 1 / (p.ratio ?? 1) : 1) + 0.45 // 0.45：上方暱稱列＋下方愛心列
    }
    return cols
  }, [])

  return (
    <div className="community" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <header className="cm-tabs" role="tablist" aria-label="社群分頁">
        {TABS.map((t, i) => (
          <button key={t} type="button" role="tab" aria-selected={tab === i} className={tab === i ? 'on' : ''} onClick={() => setTab(i)}>
            {t}
          </button>
        ))}
        <span className="cm-tab-line" style={{ transform: `translateX(${tab * 100}%)` }} aria-hidden="true" />
      </header>

      <div className="cm-pager">
        <div className="cm-track" style={{ transform: `translateX(${-tab * 100}%)` }}>
          {/* 探索社群 */}
          <section className={`cm-page ${tab === 0 ? 'on' : ''}`} aria-hidden={tab !== 0} inert={tab !== 0}>
            <div className="cm-masonry">
              {columns.map((col, ci) => (
                <div key={ci} className="cm-col">
                  {col.map((p) => (
                    <PostCard key={p.id} post={p} liked={likes.has(p.id)} onLike={toggleLike} onOpen={openLightbox} />
                  ))}
                </div>
              ))}
            </div>
          </section>

          {/* 我的貼文：和探索社群一樣的貼文框，左右兩軌 */}
          <section className={`cm-page ${tab === 1 ? 'on' : ''}`} aria-hidden={tab !== 1} inert={tab !== 1}>
            {myColumns[0].length === 0 ? (
              <p className="cm-empty">還沒有貼文～按右下角的「上傳新貼文」分享毛孩的照片吧！</p>
            ) : (
              <div className="cm-masonry">
                {myColumns.map((col, ci) => (
                  <div key={ci} className="cm-col">
                    {col.map((p) => (
                      <PostCard key={p.id} post={p} onOpen={openLightbox} />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* 右下角浮動按鈕：探索社群是「喜歡的內容」，我的貼文是「上傳新貼文」 */}
      {tab === 0 ? (
        <button type="button" className="cm-fab" onClick={() => setShowLiked(true)}>
          <Heart on={likes.size > 0} />
          喜歡的內容
        </button>
      ) : (
        <button type="button" className="cm-fab" onClick={() => setComposing(true)}>
          <svg className="cm-cam" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.2-1.8c.3-.4.7-.7 1.2-.7h3c.5 0 .9.3 1.2.7L15.9 6h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" />
            <circle cx="12" cy="12.3" r="3.4" />
          </svg>
          上傳新貼文
        </button>
      )}

      {showLiked && <LikedSheet likes={likes} onLike={toggleLike} onOpen={openLightbox} onClose={closeLiked} />}
      {composing && <Composer species={PETS[petIdx].species} onPost={post} onClose={closeComposer} />}
      {lightbox && (
        <Lightbox
          key={`${lightbox.post.id}-${lightbox.index}`}
          post={lightbox.post}
          start={lightbox.index}
          onClose={closeLightbox}
          onDelete={lightbox.post.mine ? remove : undefined}
        />
      )}
    </div>
  )
}
