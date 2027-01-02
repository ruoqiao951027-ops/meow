import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import PetArt from '../components/PetArt.jsx'
import { FALLBACK_TAGS, FEED, MY_SEED, TAG_DB } from './communityData.js'
import { deleteMyPost, loadLikes, loadMyPosts, saveLikes, saveMyPost } from '../communityStore.js'
import { getNickname } from '../profile.js'
import { apiPost } from '../apiClient.js'
import Sheet from '../components/Sheet.jsx'
import { CloseButton } from '../components/PageHead.jsx'
import { useOverlay } from '../useOverlay.js'
import { useTopColor } from '../topColor.js'
import './Community.css'

const TABS = ['探索社群', '我的貼文']
const MAX_FILES = 5 // 每篇最多 5 張
const MAX_VIDEO_MB = 60
const HIDDEN_KEY = 'meow-community-hidden-seeds'
const newPostId = () => `u${Date.now()}`

// 日期用民國年：2026-12-01 → 115/12/1
function rocDate(iso) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return `${y - 1911}/${m}/${d}`
}

// 自己的貼文顯示設定頁暱稱
const nickOf = (post) => post.nick ?? getNickname()

// ---------- 一張照片、影片（檔案還沒放進資料夾時顯示淺色佔位圖） ----------
// natural：照片照原本的比例顯示（單張貼文用）；ratio：照片讀不到時佔位圖的比例
function Media({ item, full = false, natural = false, ratio = 1 }) {
  const [broken, setBroken] = useState(false)
  if (broken || !item.src) {
    return (
      <span className={`cm-ph ${full ? 'full' : ''}`} style={natural ? { aspectRatio: ratio } : undefined} aria-label="照片準備中">
        <span aria-hidden="true">{item.emoji ?? '🐾'}</span>
      </span>
    )
  }
  const cls = full ? 'cm-media-el contain' : natural ? 'cm-media-el natural' : 'cm-media-el'
  if (item.type === 'video') {
    // 放大時才播放
    if (full) {
      return <video className={cls} src={item.src} poster={item.poster} muted autoPlay loop playsInline controls preload="metadata" onError={() => setBroken(true)} />
    }
    // 瀏覽時只顯示封面圖（上傳時截的第一個畫面），不載入影片，省電也省流量
    if (item.poster) return <img className={cls} src={item.poster} alt="" loading="lazy" />
    // 舊的貼文沒有封面：顯示影片本身（自己上傳的是本機網址，不能加 #t=… 否則 iPhone 讀不到）
    const src = item.src.startsWith('blob:') ? item.src : `${item.src}#t=0.1`
    return <video className={cls} src={src} muted playsInline preload="metadata" onError={() => setBroken(true)} />
  }
  return (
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
  // 只有一張時：寬度固定，高度跟著照片本身的比例
  return (
    <div className={`cm-gallery n${n}`}>
      {post.media.slice(0, MAX_FILES).map((m, i) => (
        <button key={i} type="button" className="cm-cell" onClick={() => onOpen(post, i)} aria-label={`放大第 ${i + 1} 張`}>
          <Media item={m} natural={n === 1} ratio={post.ratio ?? 1} />
          {m.type === 'video' && <span className="cm-play" aria-hidden="true">▶</span>}
        </button>
      ))}
    </div>
  )
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </svg>
  )
}

// 貼文上的 hashtag：點了看同一個標籤的照片
function TagLinks({ tags, onTag }) {
  return tags.map((t) => (
    <button
      key={t}
      type="button"
      className="cm-tag cm-tag-link"
      onClick={(e) => {
        e.stopPropagation() // 點標籤不要順便打開貼文
        onTag(t)
      }}
      aria-label={`看 ${t} 的照片`}
    >
      {t}
    </button>
  ))
}

// ---------- 一則貼文：上方暱稱＋日期、中間照片、下方愛心數＋hashtag ----------
function PostCard({ post, liked, onLike, onOpen, onTag }) {
  const count = post.likes + (liked ? 1 : 0)
  // 點上方暱稱列或下方 hashtag 列的白色區塊，也會打開貼文（從第一張開始）
  const openFirst = () => onOpen(post, 0)
  return (
    <article className="cm-post">
      <header className="cm-post-head cm-tap" onClick={openFirst}>
        <span className="cm-nick">{nickOf(post)}</span>
        <time className="cm-date" dateTime={post.date}>{rocDate(post.date)}</time>
      </header>
      <Gallery post={post} onOpen={onOpen} />
      <footer className="cm-post-foot cm-tap" onClick={openFirst}>
        {onLike ? (
          <button
            type="button"
            className={`cm-like ${liked ? 'on' : ''}`}
            onClick={(e) => {
              e.stopPropagation() // 按愛心不要順便打開貼文
              onLike(post.id)
            }}
            aria-pressed={liked}
            aria-label={`${liked ? '取消喜歡' : '喜歡'}，目前 ${count} 個愛心`}
          >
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
        <TagLinks tags={post.tags} onTag={onTag} />
      </footer>
    </article>
  )
}

// ---------- 探索社群的貼文：只有照片，角落一顆小愛心；暱稱、日期、hashtag 點進去才看得到 ----------
function PhotoPost({ post, liked, onLike, onOpen }) {
  return (
    <article className="cm-photo" aria-label={`${nickOf(post)}的貼文`}>
      <Gallery post={post} onOpen={onOpen} />
      {/* 自己的貼文不能按愛心 */}
      {onLike && (
        <button
          type="button"
          className={`cm-like cm-photo-like ${liked ? 'on' : ''}`}
          onClick={() => onLike(post.id)}
          aria-pressed={liked}
          aria-label={liked ? '取消喜歡' : '喜歡'}
        >
          <Heart on={liked} />
        </button>
      )}
    </article>
  )
}

// ---------- 放大看照片：左右箭頭（或左右滑）切換同一篇的照片／影片 ----------
// 貼文的分享連結：打開後會直接顯示這篇貼文
const postLink = (post) => `${location.origin}/community?post=${encodeURIComponent(post.id)}`

function Lightbox({ post, start, linked, onClose, onTag, onEdit, onDelete }) {
  const [i, setI] = useState(start)
  const n = post.media.length
  const go = useCallback((d) => setI((v) => (v + d + n) % n), [n])
  useTopColor('#1e1e24')
  useOverlay(onClose, undefined, !linked) // 從分享連結打開的，返回就回到原本的地方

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
    touch.current = e.target.closest('video, .cm-lb-top') ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  const onTouchEnd = (e) => {
    const s = touch.current
    touch.current = null
    if (!s || n < 2) return
    const dx = e.changedTouches[0].clientX - s.x
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.changedTouches[0].clientY - s.y)) go(dx < 0 ? 1 : -1)
  }

  // 分享照片：iPhone 要求「點下去當下」就叫出分享選單，所以打開貼文時就先把所有檔案讀好
  const shareFiles = useRef([])
  const [shareCount, setShareCount] = useState(0) // 可以分享的照片／影片數
  useEffect(() => {
    let alive = true
    shareFiles.current = []
    if (!navigator.canShare) return
    Promise.all(
      post.media.map((m, k) =>
        fetch(m.src)
          .then((r) => (r.ok ? r.blob() : null))
          .then((blob) => {
            if (!blob?.size || !/^(image|video)\//.test(blob.type)) return null
            const ext = blob.type.split('/')[1].split('+')[0]
            return new File([blob], `毛日子-${k + 1}.${ext}`, { type: blob.type })
          })
          .catch(() => null), // 照片還沒放進資料夾的，就跳過
      ),
    ).then((files) => {
      if (!alive) return
      const ok = files.filter(Boolean)
      // 整篇一起分享不行的話（例如檔案太大），至少分享一張
      if (ok.length && navigator.canShare({ files: ok })) shareFiles.current = ok
      else shareFiles.current = ok.filter((f) => navigator.canShare({ files: [f] })).slice(0, 1)
      setShareCount(shareFiles.current.length)
    })
    return () => {
      alive = false
    }
  }, [post])

  const [menu, setMenu] = useState(false)
  const [toast, setToast] = useState('')
  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 1800)
  }
  const text = `${nickOf(post)} 在「毛日子」分享的毛孩日常 ${post.tags.join(' ')}`.trim()

  // 分享連結：點開就是這篇貼文
  const shareLink = async () => {
    setMenu(false)
    const url = postLink(post)
    try {
      if (navigator.share) return await navigator.share({ title: '毛日子', text, url })
      await navigator.clipboard.writeText(url)
      showToast('已複製貼文連結')
    } catch (err) {
      if (err?.name !== 'AbortError') showToast('這個瀏覽器不支援分享')
    }
  }
  // 分享照片：一次分享整篇的照片／影片
  const sharePhotos = async () => {
    setMenu(false)
    try {
      await navigator.share({ files: shareFiles.current, text })
    } catch (err) {
      if (err?.name !== 'AbortError') showToast('這個瀏覽器不支援分享照片')
    }
  }

  // 點空白處就關掉（點到照片本身不會）
  const onStageClick = (e) => {
    e.stopPropagation()
    if (e.target === e.currentTarget) onClose()
  }

  return createPortal(
    <div className="cm-lightbox" role="dialog" aria-modal="true" aria-label="放大的照片" onClick={onClose} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {/* 上方：分享、編輯、刪除（自己的貼文才有編輯和刪除）、關閉 */}
      <div className="cm-lb-top" onClick={(e) => e.stopPropagation()}>
        <div className="cm-lb-share">
          <button type="button" className="cm-lb-btn" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12" />
            </svg>
            分享貼文
          </button>
          {menu && (
            <div className="cm-share-menu" role="menu">
              <button type="button" role="menuitem" onClick={shareLink}>
                🔗 分享連結
                <small>點開就是這篇貼文</small>
              </button>
              {shareCount > 0 && (
                <button type="button" role="menuitem" onClick={sharePhotos}>
                  🖼️ 分享照片
                  <small>整篇 {shareCount} 個照片／影片</small>
                </button>
              )}
              {post.mine && !post.seed && <p className="cm-share-note">自己上傳的貼文目前只存在這支手機，別人打開連結會看不到內容</p>}
            </div>
          )}
        </div>
        {onEdit && (
          <button type="button" className="cm-lb-btn" onClick={() => onEdit(post)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16zM13.5 6.5l4 4" />
            </svg>
            編輯貼文
          </button>
        )}
        {onDelete && (
          <button type="button" className="cm-lb-btn danger" onClick={() => onDelete(post)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7M10.5 11v5M13.5 11v5" />
            </svg>
            刪除貼文
          </button>
        )}
      </div>
      <CloseButton className="dark cm-lb-close" onClick={onClose} />
      {toast && <p className="cm-lb-toast" role="status">{toast}</p>}
      <div className="cm-lb-stage" onClick={onStageClick}>
        <Media key={i} item={post.media[i]} full />
      </div>
      {/* 左右箭頭：圖示小、可以按的範圍大 */}
      {n > 1 && (
        <>
          <button type="button" className="cm-lb-arrow left" onClick={(e) => { e.stopPropagation(); go(-1) }} aria-label="上一張">
            <span aria-hidden="true">‹</span>
          </button>
          <button type="button" className="cm-lb-arrow right" onClick={(e) => { e.stopPropagation(); go(1) }} aria-label="下一張">
            <span aria-hidden="true">›</span>
          </button>
        </>
      )}
      <div className="cm-lb-info" onClick={(e) => e.stopPropagation()}>
        <div>
          <p className="cm-lb-nick">
            {nickOf(post)} <span>{rocDate(post.date)}</span>
          </p>
          <p className="cm-lb-tags"><TagLinks tags={post.tags} onTag={onTag} /></p>
        </div>
        {n > 1 && <span className="cm-lb-count">{i + 1} / {n}</span>}
      </div>
    </div>,
    document.body,
  )
}

// ---------- 喜歡的內容：雙軌，依按愛心的時間由新到舊 ----------
// 第 1、3、5… 篇放左軌，第 2、4、6… 篇放右軌（左右左右的順序），每軌各自往下接，不會留空隙
function LikedSheet({ likes, onLike, onOpen, onTag, onClose }) {
  const list = FEED.filter((p) => likes.has(p.id)).sort((a, b) => Number(likes.get(b.id)) - Number(likes.get(a.id)))
  const cols = [list.filter((_, i) => i % 2 === 0), list.filter((_, i) => i % 2 === 1)]
  return (
    <Sheet label="喜歡的內容" title={<><Heart on /> 喜歡的內容</>} onClose={onClose} className="cm-modal">
      {list.length === 0 ? (
        <><PetArt face /><p className="cm-empty">還沒有按過愛心～看到喜歡的貼文，點下方的 ♡ 就會收進這裡。</p></>
      ) : (
        <div className="cm-masonry">
          {cols.map((col, ci) => (
            <div key={ci} className="cm-col">
              {col.map((p) => (
                <PostCard key={p.id} post={p} liked onLike={onLike} onOpen={onOpen} onTag={onTag} />
              ))}
            </div>
          ))}
        </div>
      )}
    </Sheet>
  )
}

// 左右兩軌，每篇放進目前比較短的那一軌
function balance(posts) {
  const cols = [[], []]
  const h = [0, 0]
  for (const p of posts) {
    const c = h[0] <= h[1] ? 0 : 1
    cols[c].push(p)
    h[c] += (p.media.length === 1 ? 1 / (p.ratio ?? 1) : 1) + 0.05 // 0.05：貼文之間的空隙
  }
  return cols
}

// ---------- 搜尋標籤：依輸入的關鍵字列出相關標籤，有照片的排在前面 ----------
function TagSearch({ posts, onTag, onClose }) {
  const [query, setQuery] = useState('')
  const count = useMemo(() => {
    const m = new Map()
    for (const p of posts) for (const t of new Set(p.tags)) m.set(t, (m.get(t) ?? 0) + 1)
    return m
  }, [posts])
  const q = query.replace(/^[#＃\s]+/, '').trim().toLowerCase()
  const hit = (t) => t.toLowerCase().includes(q)
  // 還沒打字時不列出標籤，打了關鍵字才顯示相關的
  const used = q ? [...count.keys()].filter(hit).sort((a, b) => count.get(b) - count.get(a)) : [] // 篇數多的在前
  const rest = q ? TAG_DB.filter((t) => !count.has(t) && hit(t)) : []
  const chip = (t) => (
    <button key={t} type="button" className={`cm-chip ${count.has(t) ? 'has' : ''}`} onClick={() => onTag(t)}>
      {t}
      {count.has(t) && <small aria-label={`，${count.get(t)} 篇`}>{count.get(t)}</small>}
    </button>
  )
  return (
    <Sheet label="搜尋標籤" onClose={onClose} className="cm-modal cm-find">
      <div className="cm-find-bar">
        <SearchIcon />
        <input
          type="search"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()}
          placeholder="搜尋標籤，例如：柴犬"
          aria-label="搜尋標籤"
          autoComplete="off"
          autoFocus
        />
      </div>
      {!q && <p className="cm-empty">輸入關鍵字，就會列出相關的標籤</p>}
      {used.length > 0 && (
        <section>
          <h2 className="cm-find-title">有照片的標籤</h2>
          <div className="cm-chips">{used.map(chip)}</div>
        </section>
      )}
      {rest.length > 0 && (
        <section>
          <h2 className="cm-find-title">還沒有照片的標籤</h2>
          <div className="cm-chips">{rest.map(chip)}</div>
        </section>
      )}
      {q && !used.length && !rest.length && <p className="cm-empty" role="status">找不到「{q}」相關的標籤，換個關鍵字試試看</p>}
    </Sheet>
  )
}

// ---------- 一個標籤的照片：別人的和自己的貼文都算，由新到舊 ----------
function TagSheet({ tag, posts, likes, onLike, onOpen, onClose }) {
  const list = posts.filter((p) => p.tags.includes(tag)).sort((a, b) => b.date.localeCompare(a.date))
  return (
    <Sheet label={tag} onClose={onClose} className="cm-modal">
      {list.length === 0 ? (
        <><PetArt face /><p className="cm-empty">還沒有 {tag} 的照片</p></>
      ) : (
        <div className="cm-masonry">
          {balance(list).map((col, ci) => (
            <div key={ci} className="cm-col">
              {col.map((p) => (
                <PhotoPost key={p.id} post={p} liked={likes.has(p.id)} onLike={p.mine ? undefined : onLike} onOpen={onOpen} />
              ))}
            </div>
          ))}
        </div>
      )}
    </Sheet>
  )
}

// 等某個事件，最多等 ms 毫秒（影片讀不到時不會一直卡住）
const waitFor = (el, ok, ms = 8000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms)
    el.addEventListener(ok, () => (clearTimeout(t), resolve()), { once: true })
    el.addEventListener('error', () => (clearTimeout(t), reject(new Error('load error'))), { once: true })
  })

// 讀出照片，或影片 0.5 秒左右的畫面，畫到 canvas（最長邊 max px）
async function drawFrame(url, type, max) {
  let el
  if (type === 'video') {
    el = document.createElement('video')
    el.muted = true
    el.playsInline = true
    el.preload = 'auto'
    el.src = url
    el.load()
    await waitFor(el, 'loadeddata')
    el.currentTime = Math.min(0.5, (el.duration || 1) / 2)
    await waitFor(el, 'seeked')
  } else {
    el = new Image()
    el.src = url
    await el.decode()
  }
  const w = el.videoWidth || el.naturalWidth
  const h = el.videoHeight || el.naturalHeight
  if (!w || !h) throw new Error('讀不到照片')
  const s = Math.min(1, max / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * s)
  c.height = Math.round(h * s)
  c.getContext('2d').drawImage(el, 0, 0, c.width, c.height)
  return c
}

// 影片的封面圖：截一張畫面存成 JPEG（瀏覽時顯示這張，不用載入整支影片）
async function makePoster(file) {
  const url = URL.createObjectURL(file)
  try {
    const c = await drawFrame(url, 'video', 720)
    return await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.85))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

// 給 AI 看的照片：縮小到最長邊 512px 的 JPEG，回傳 { media_type, data }
// 影片有封面圖就直接用封面，比較快
async function toTagImage(item, max = 512) {
  const c = item.poster ? await drawFrame(item.poster, 'image', max) : await drawFrame(item.url, item.type, max)
  return { media_type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.8).split(',')[1] }
}

// 上傳的照片轉成一般亮度（SDR）的 JPEG、最長邊 2048px：
// iPhone 的 HDR 照片在 Safari 會被顯示得特別亮（截圖時更明顯，整個畫面還會變灰），轉過之後在哪裡看都一樣，也比較省空間
// GIF 動圖不轉（轉了會變成靜態）；轉失敗就用原檔
async function toSdrJpeg(file, max = 2048) {
  if (file.type === 'image/gif') return file
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * s)
    c.height = Math.round(img.naturalHeight * s)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.9))
    if (!blob) return file
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified })
  } catch {
    return file
  } finally {
    URL.revokeObjectURL(url)
  }
}

// ---------- 上傳新貼文：照片／影片最多 5 個（上二下三），hashtag 只能從標籤庫選 ----------
const MAX_TAGS = 10

// editing：要編輯的貼文（沒有就是發布新貼文）
function Composer({ editing, onPost, onClose }) {
  // [{ file, url, type, poster, posterBlob }]：新選的檔案有 file；編輯時原本就有的照片只有 url
  // 影片另外有 poster（封面圖網址）；新選的影片封面在 posterBlob
  const [items, setItems] = useState(() =>
    editing ? editing.media.map((m) => ({ file: null, url: m.src, type: m.type, emoji: m.emoji, poster: m.poster })) : [],
  )
  const [tags, setTags] = useState(() => editing?.tags ?? [])
  const [suggested, setSuggested] = useState([])
  const [analyzing, setAnalyzing] = useState(Boolean(editing)) // 編輯時一打開就請 AI 分析
  const [aiNote, setAiNote] = useState('') // AI 沒辦法分析時的說明
  const [query, setQuery] = useState('')
  const [err, setErr] = useState('')
  // 提醒出現後，下一次點任何地方（空白、標籤、按鈕都算）就消失
  useEffect(() => {
    if (!err) return
    const clear = () => setErr('')
    document.addEventListener('pointerdown', clear, { once: true, capture: true })
    return () => document.removeEventListener('pointerdown', clear, { capture: true })
  }, [err])
  const [saving, setSaving] = useState(false)
  const inputRef = useRef(null)
  const runId = useRef(0) // 只採用最後一次分析的結果
  const itemsRef = useRef(items)
  useEffect(() => {
    itemsRef.current = items
  }, [items])
  useEffect(
    () => () => {
      runId.current++
      itemsRef.current.forEach((f) => {
        if (f.file) URL.revokeObjectURL(f.url)
        if (f.posterBlob) URL.revokeObjectURL(f.poster)
      })
    },
    [],
  )

  // AI 看照片推薦標籤：前 2 個照片／影片縮小成 512px 的 JPEG（影片截一張畫面）送給 /api/tags
  // AI 失敗時退回常用標籤，不會卡住
  const runAnalysis = async (list) => {
    const id = ++runId.current
    const images = (await Promise.all(list.slice(0, 2).map((it) => toTagImage(it).catch(() => null)))).filter(Boolean)
    let tags = []
    let note = ''
    if (images.length) {
      try {
        const res = await apiPost('/api/tags', { images })
        const data = await res.json().catch(() => ({}))
        if (res.ok) tags = data.tags ?? []
        else note = data.error || 'AI 暫時無法分析照片'
      } catch (e) {
        note = e.message || 'AI 暫時無法分析照片'
      }
    } else note = '讀不到照片內容'
    if (id !== runId.current) return // 期間又換了照片，以新的為準
    if (!tags.length) {
      tags = [...FALLBACK_TAGS, ...(list.some((f) => f.type === 'video') ? ['#影片日常'] : [])]
      note = `${note || 'AI 沒有找到合適的標籤'}，先提供常用標籤`
    }
    setSuggested(tags)
    setAiNote(note)
    setAnalyzing(false)
  }
  const analyze = (list) => {
    setAnalyzing(true)
    setAiNote('')
    runAnalysis(list)
  }
  // 編輯貼文：一打開就分析原本的照片
  const editStarted = useRef(false)
  useEffect(() => {
    if (!editing || editStarted.current) return
    editStarted.current = true
    runAnalysis(itemsRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 同一個檔案（檔名、大小、修改時間都一樣）不能重複放
  const fileKey = (f) => `${f.name}|${f.size}|${f.lastModified}`

  const pick = async (e) => {
    const chosen = [...(e.target.files || [])]
    e.target.value = ''
    const current = itemsRef.current
    // 重複判斷用「原始檔案」的檔名、大小、修改時間（照片會轉檔，所以另外記在 key）
    const seen = new Set(current.map((it) => it.key ?? (it.file ? fileKey(it.file) : it.url)))
    const picked = []
    let dup = 0
    let msg = ''
    for (const f of chosen) {
      const type = f.type.startsWith('video/') ? 'video' : f.type.startsWith('image/') ? 'image' : null
      if (!type) continue
      if (seen.has(fileKey(f))) {
        dup++
        continue
      }
      if (type === 'video' && f.size > MAX_VIDEO_MB * 1024 * 1024) {
        msg = `影片太大了，請選 ${MAX_VIDEO_MB} MB 以內的影片`
        continue
      }
      seen.add(fileKey(f))
      picked.push({ f, type })
    }
    const room = MAX_FILES - current.length
    if (picked.length > room) msg = `每篇最多 ${MAX_FILES} 個，多的沒有加進來`
    else if (dup) msg = '無法加入重複的照片/影片'
    setErr(msg)
    const toAdd = picked.slice(0, room)
    if (!toAdd.length) return
    // 照片轉成一般亮度的 JPEG；影片維持原檔，另外截一張封面圖
    const added = await Promise.all(
      toAdd.map(async ({ f, type }) => {
        if (type === 'video') {
          const posterBlob = await makePoster(f)
          return { file: f, url: URL.createObjectURL(f), type, key: fileKey(f), posterBlob, poster: posterBlob ? URL.createObjectURL(posterBlob) : undefined }
        }
        const file = await toSdrJpeg(f)
        return { file, url: URL.createObjectURL(file), type, key: fileKey(f) }
      }),
    )
    const base = itemsRef.current
    const next = [...base, ...added].slice(0, MAX_FILES)
    if (!base.length) analyze(next) // 第一次放照片就請 AI 推薦標籤
    setItems(next)
  }

  const removeAt = (i) => {
    if (items[i].file) URL.revokeObjectURL(items[i].url)
    if (items[i].posterBlob) URL.revokeObjectURL(items[i].poster)
    const next = items.filter((_, j) => j !== i)
    setItems(next)
    if (!next.length) {
      runId.current++ // 照片都拿掉了，進行中的分析結果不用了
      setAnalyzing(false)
      setSuggested([])
      setAiNote('')
    }
  }

  // 用最新的已選清單計算（連續快速點也不會漏掉）；超過上限時在「已選 10/10」旁邊提醒
  const [tagFull, setTagFull] = useState(false)
  const toggleTag = (t) => {
    setTags((prev) => {
      if (prev.includes(t)) {
        setTagFull(false)
        return prev.filter((x) => x !== t)
      }
      if (prev.length >= MAX_TAGS) {
        setTagFull(true)
        return prev
      }
      setTagFull(false)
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
      await onPost({ items: items.map(({ file, url, type, emoji, poster, posterBlob }) => ({ file, url, type, emoji, poster, posterBlob })), tags })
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
    <Sheet label={editing ? '編輯貼文' : '上傳新貼文'} onClose={onClose} className="cm-modal cm-composer">
      <form onSubmit={submit}>
        {/* 預覽貼文：和真正的貼文同一種排版，只是小一點 */}
        <article className="cm-post cm-preview">
          <header className="cm-post-head">
            <h2 className="cm-preview-title">照片和影片</h2>
            <span className="cm-date">{items.length}/{MAX_FILES}</span>
          </header>
          {items.length === 0 ? (
            <button type="button" className="cm-add-big" onClick={() => inputRef.current?.click()}>
              <b aria-hidden="true">＋</b>
              <span>點擊新增照片或影片</span>
              <small>最多 {MAX_FILES} 個</small>
            </button>
          ) : (
            <div className={`cm-gallery n${items.length}`}>
              {items.map((it, i) => (
                <div key={it.url} className="cm-cell">
                  {/* 和貼文同一個元件：影片顯示封面圖；假資料的檔案還沒放進資料夾時顯示佔位圖 */}
                  <Media item={{ src: it.url, type: it.type, emoji: it.emoji, poster: it.poster }} natural={items.length === 1} />
                  {it.type === 'video' && <span className="cm-play" aria-hidden="true">▶</span>}
                  <button type="button" className="cm-slot-del" onClick={() => removeAt(i)} aria-label={`移除第 ${i + 1} 個`}>×</button>
                </div>
              ))}
              {items.length < MAX_FILES && (
                <button type="button" className="cm-add-more" onClick={() => inputRef.current?.click()} aria-label="再新增照片或影片">
                  ＋
                </button>
              )}
            </div>
          )}
          {/* 下方：愛心＋目前選的標籤（點標籤可以拿掉） */}
          <footer className="cm-post-foot">
            <span className="cm-like on" aria-hidden="true">
              <Heart on />
            </span>
            {tags.length ? (
              tags.map((t) => (
                <button key={t} type="button" className="cm-tag cm-tag-btn" onClick={() => toggleTag(t)} aria-label={`拿掉標籤 ${t}`}>
                  {t}
                </button>
              ))
            ) : (
              <span className="cm-hint small">從下方點選標籤</span>
            )}
          </footer>
        </article>
        {/* 照片相關的提醒（重複、太大、超過 5 個）放在預覽正下方 */}
        {err && <p className="cm-err" role="alert">{err}</p>}
        <input ref={inputRef} type="file" accept="image/*,video/*" multiple hidden onChange={pick} />

        {/* 自動推薦 */}
        <div className="cm-tag-sec">
          <p className="cm-tag-label">
            自動推薦 Hashtag 標籤
            {items.length > 0 && !analyzing && (
              <button type="button" className="cm-reanalyze" onClick={() => analyze(items)}>
                ↻ 重新推薦
              </button>
            )}
          </p>
          {aiNote && !analyzing && <p className="cm-hint ai-note">{aiNote}</p>}
          {analyzing ? (
            <p className="cm-hint">🔍 AI 正在看照片內容…</p>
          ) : suggested.length ? (
            <div className="cm-chips">{suggested.map(chip)}</div>
          ) : (
            <p className="cm-hint">新增照片或影片後，會依內容自動推薦標籤</p>
          )}
        </div>

        {/* 搜尋標籤庫 */}
        <div className="cm-tag-sec">
          <label className="cm-tag-label" htmlFor="cm-tag-search">
            Hashtag 標籤搜尋 <small>已選 {tags.length}/{MAX_TAGS}</small>
            {tagFull && (
              <span className="cm-tag-warn" role="alert">
                標籤最多 {MAX_TAGS} 個
              </span>
            )}
          </label>
          <input id="cm-tag-search" className="cm-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="請輸入關鍵字" autoComplete="off" />
          {q &&
            (results.length ? (
              <div className="cm-chips">{results.map(chip)}</div>
            ) : (
              <p className="cm-hint">標籤庫裡沒有「{q}」相關的標籤</p>
            ))}
        </div>

        <button type="submit" className="cm-btn cm-submit" disabled={!items.length || saving}>
          {saving ? '儲存中…' : editing ? '儲存修改' : '確認上傳'}
        </button>
      </form>
    </Sheet>
  )
}

// IndexedDB 存的貼文 → 畫面用的格式（舊版只有一個 blob 也能讀）
// files 裡的每一個：上傳的檔案存 blob；編輯示範貼文時沿用的照片存 src（網址）；影片的封面存 poster（Blob 或網址）
function fromStored(p) {
  const files = p.files ?? [{ blob: p.blob, type: p.type }]
  return {
    id: p.id,
    tags: p.tags ?? [],
    likes: p.likes ?? 0,
    date: p.createdAt,
    mine: true,
    media: files.map((f) => ({
      src: f.blob ? URL.createObjectURL(f.blob) : f.src,
      type: f.type?.startsWith('video') ? 'video' : 'image',
      emoji: f.emoji,
      poster: f.poster instanceof Blob ? URL.createObjectURL(f.poster) : f.poster,
    })),
  }
}

// 舊的影片貼文沒有封面：補截一張存回去（只做一次）。回傳補好的貼文，沒有要補就回傳 null
async function addMissingPosters(entry) {
  const files = entry.files ?? [{ blob: entry.blob, type: entry.type }]
  if (!files.some((f) => f.type?.startsWith('video') && f.blob && !f.poster)) return null
  const fixed = await Promise.all(
    files.map(async (f) => (f.type?.startsWith('video') && f.blob && !f.poster ? { ...f, poster: (await makePoster(f.blob)) ?? undefined } : f)),
  )
  if (!fixed.some((f, i) => f.poster && !files[i].poster)) return null
  const next = { ...entry, files: fixed }
  delete next.blob
  delete next.type
  await saveMyPost(next).catch(() => {})
  return next
}

// 網頁上的媒體網址 → 存起來用的 Blob（自己上傳的是 blob: 網址，讀回檔案）
const urlToBlob = async (url) => (await fetch(url)).blob()

// 網址帶 ?post=貼文編號 時（別人分享的連結），一打開就顯示那篇
const linkedPostId = () => new URLSearchParams(location.search).get('post')
const findStaticPost = (id) => {
  if (!id) return null
  const f = FEED.find((p) => p.id === id)
  if (f) return { post: f, tab: 0 }
  const s = MY_SEED.find((p) => p.id === id)
  return s ? { post: { ...s, mine: true, seed: true }, tab: 1 } : null
}
const clearLink = () => {
  if (linkedPostId()) history.replaceState(history.state, '', location.pathname)
}

export default function Community() {
  // 從分享連結打開：直接切到那篇貼文所在的分頁並放大
  const [linked] = useState(() => findStaticPost(linkedPostId()))
  const [tab, setTab] = useState(linked?.tab ?? 0)
  const [likes, setLikes] = useState(loadLikes)
  const [lightbox, setLightbox] = useState(() => (linked ? { post: linked.post, index: 0, linked: true } : null)) // { post, index }
  const [showLiked, setShowLiked] = useState(false)
  const [searching, setSearching] = useState(false)
  const [tag, setTag] = useState(null) // 正在看哪個標籤的照片
  const [composing, setComposing] = useState(false) // false／true（新貼文）／貼文物件（編輯）
  const [mine, setMine] = useState([])

  // 讀取自己發布過的貼文（分享連結指向自己上傳的貼文時，讀完再打開）
  useEffect(() => {
    let alive = true
    loadMyPosts().then((list) => {
      if (!alive) return
      const posts = list.map(fromStored)
      setMine(posts)
      const id = linkedPostId()
      const own = id && posts.find((p) => p.id === id)
      if (own) {
        setTab(1)
        setLightbox({ post: own, index: 0, linked: true })
      }
      // 之前上傳、還沒有封面的影片：在背景補截封面，補好就換上
      list.forEach((entry) =>
        addMissingPosters(entry).then((fixed) => {
          if (!fixed || !alive) return
          setMine((cur) => cur.map((p) => (p.id === fixed.id ? fromStored(fixed) : p)))
        }),
      )
    })
    return () => {
      alive = false
    }
  }, [])
  const mineRef = useRef(mine)
  useEffect(() => {
    mineRef.current = mine
  }, [mine])
  useEffect(
    () => () =>
      mineRef.current.forEach((p) =>
        p.media.forEach((m) => {
          if (m.src.startsWith('blob:')) URL.revokeObjectURL(m.src)
          if (m.poster?.startsWith('blob:')) URL.revokeObjectURL(m.poster)
        }),
      ),
    [],
  )

  // 一開始就有的示範貼文也可以刪：記住刪掉了哪幾篇
  const [hiddenSeeds, setHiddenSeeds] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(HIDDEN_KEY)) ?? []
    } catch {
      return []
    }
  })
  // 我的貼文：依上傳時間由新到舊，第 1、3、5… 篇放左軌，第 2、4、6… 篇放右軌
  const myPosts = useMemo(
    () =>
      [...mine, ...MY_SEED.filter((p) => !hiddenSeeds.includes(p.id)).map((p) => ({ ...p, mine: true, seed: true }))].sort((a, b) =>
        b.date.localeCompare(a.date),
      ),
    [mine, hiddenSeeds],
  )
  const myColumns = [myPosts.filter((_, i) => i % 2 === 0), myPosts.filter((_, i) => i % 2 === 1)]
  const allPosts = useMemo(() => [...FEED, ...myPosts], [myPosts]) // 搜尋標籤用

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
  const closeLightbox = useCallback(() => {
    clearLink() // 關掉後網址回到 /community，重新整理不會又跳出來
    setLightbox(null)
  }, [])
  const openTag = useCallback((t) => {
    clearLink()
    setLightbox(null) // 從放大的照片點標籤：關掉照片，換成那個標籤的頁面
    setTag(t)
  }, [])
  const closeTag = useCallback(() => setTag(null), [])
  const closeSearch = useCallback(() => setSearching(false), [])
  const closeLiked = useCallback(() => setShowLiked(false), [])
  const closeComposer = useCallback(() => setComposing(false), [])

  // 發布或儲存編輯：新貼文的上傳時間用現在；編輯沿用原本的時間和愛心數
  const post = async ({ items, tags }) => {
    const editing = typeof composing === 'object' ? composing : null
    const files = await Promise.all(
      items.map(async (it) => {
        // 影片封面：新選的用剛截的；原本就有的從網址讀回來
        const poster = it.posterBlob ?? (it.poster?.startsWith('blob:') ? await urlToBlob(it.poster).catch(() => undefined) : it.poster)
        if (it.file) return { blob: it.file, type: it.file.type, ...(poster && { poster }) }
        // 原本就有的照片：自己上傳的（blob: 網址）讀回檔案存起來；示範貼文的照片存網址
        if (it.url.startsWith('blob:')) {
          const blob = await urlToBlob(it.url)
          return { blob, type: blob.type || it.type, ...(poster && { poster }) }
        }
        return { src: it.url, type: it.type, emoji: it.emoji, ...(poster && { poster }) }
      }),
    )
    const entry = {
      id: editing && !editing.seed ? editing.id : newPostId(),
      files,
      tags,
      likes: editing?.likes ?? 0,
      createdAt: editing?.date ?? new Date().toISOString(),
    }
    await saveMyPost(entry)
    const saved = fromStored(entry)
    if (editing?.seed) hideSeed(editing.id) // 編輯示範貼文：存成自己的貼文，原本那篇藏起來
    setMine((list) => {
      const old = list.find((p) => p.id === entry.id)
      old?.media.forEach((m) => m.src.startsWith('blob:') && URL.revokeObjectURL(m.src))
      return [saved, ...list.filter((p) => p.id !== entry.id)]
    })
    setComposing(false)
    setTab(1)
  }

  const hideSeed = (id) => {
    setHiddenSeeds((prev) => {
      const next = [...prev, id]
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify(next))
      } catch {
        /* 存不了就算了 */
      }
      return next
    })
  }

  // 編輯：關掉放大圖，打開預先填好的編輯視窗
  const edit = (p) => {
    closeLightbox()
    setTag(null)
    setSearching(false)
    setComposing(p)
  }

  const remove = async (p) => {
    if (!window.confirm('確定要刪除這篇貼文嗎？')) return
    if (p.seed) {
      hideSeed(p.id)
    } else {
      await deleteMyPost(p.id).catch(() => {})
      p.media.forEach((m) => m.src.startsWith('blob:') && URL.revokeObjectURL(m.src))
      setMine((list) => list.filter((x) => x.id !== p.id))
    }
    closeLightbox()
  }

  // 左右滑切換「探索社群／我的貼文」
  const touch = useRef(null)
  const onTouchStart = (e) => {
    touch.current = null
    // 彈出視窗裡滑動不算（視窗用 portal 放在 body，但 React 事件還是會冒泡到這裡）
    if (e.touches.length !== 1 || e.target.closest?.('input, textarea, video[controls], .page-sheet, .cm-lightbox')) return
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

  const columns = useMemo(() => balance(FEED), []) // 探索社群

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
                    <PhotoPost key={p.id} post={p} liked={likes.has(p.id)} onLike={toggleLike} onOpen={openLightbox} />
                  ))}
                </div>
              ))}
            </div>
          </section>

          {/* 我的貼文：有框的貼文（暱稱、愛心數、hashtag），左右兩軌 */}
          <section className={`cm-page ${tab === 1 ? 'on' : ''}`} aria-hidden={tab !== 1} inert={tab !== 1}>
            {myColumns[0].length === 0 ? (
              <><PetArt face /><p className="cm-empty">還沒有貼文～按右下角的「上傳新貼文」分享毛孩的照片吧！</p></>
            ) : (
              <div className="cm-masonry">
                {myColumns.map((col, ci) => (
                  <div key={ci} className="cm-col">
                    {col.map((p) => (
                      <PostCard key={p.id} post={p} onOpen={openLightbox} onTag={openTag} />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* 左下角：搜尋標籤 */}
      <button type="button" className="cm-fab cm-fab-find" onClick={() => setSearching(true)} aria-label="搜尋標籤">
        <SearchIcon />
        搜尋
      </button>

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

      {showLiked && <LikedSheet likes={likes} onLike={toggleLike} onOpen={openLightbox} onTag={openTag} onClose={closeLiked} />}
      {searching && <TagSearch posts={allPosts} onTag={openTag} onClose={closeSearch} />}
      {tag && <TagSheet key={tag} tag={tag} posts={allPosts} likes={likes} onLike={toggleLike} onOpen={openLightbox} onClose={closeTag} />}
      {composing && (
        <Composer
          key={typeof composing === 'object' ? composing.id : 'new'}
          editing={typeof composing === 'object' ? composing : null}
          onPost={post}
          onClose={closeComposer}
        />
      )}
      {lightbox && (
        <Lightbox
          key={`${lightbox.post.id}-${lightbox.index}`}
          post={lightbox.post}
          start={lightbox.index}
          linked={lightbox.linked}
          onClose={closeLightbox}
          onTag={openTag}
          onEdit={lightbox.post.mine ? edit : undefined}
          onDelete={lightbox.post.mine ? remove : undefined}
        />
      )}
    </div>
  )
}
