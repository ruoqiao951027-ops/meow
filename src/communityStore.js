// 社群頁的資料：自己發布的貼文存在瀏覽器的 IndexedDB（照片、影片都存得下），愛心存在 localStorage
const DB = 'meow-community'
const STORE = 'posts'

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx(mode, fn) {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const result = fn(t.objectStore(STORE))
    t.oncomplete = () => resolve(result?.result ?? result)
    t.onerror = () => reject(t.error)
  })
}

// 回傳 [{ id, files: [{ blob 或 src, type }], tags, likes, createdAt }]，新的在前
// 貼文不綁定特定寵物：一篇可以同時有貓、狗，甚至別人家的毛孩
export async function loadMyPosts() {
  try {
    const list = await tx('readonly', (s) => s.getAll())
    return (list || []).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  } catch {
    return []
  }
}

export const saveMyPost = (post) => tx('readwrite', (s) => s.put(post))
export const deleteMyPost = (id) => tx('readwrite', (s) => s.delete(id))

// ---------- 愛心：記住每篇是什麼時候按的（「我喜歡的內容」依按愛心的時間排序） ----------
const LIKE_KEY = 'meow-community-likes'
// 回傳 Map(id → 按愛心的時間)
export function loadLikes() {
  try {
    const raw = JSON.parse(localStorage.getItem(LIKE_KEY))
    // 舊版只存 id 陣列：照陣列順序當作按的先後
    if (Array.isArray(raw)) return new Map(raw.map((id, i) => [id, i + 1]))
    return new Map(Object.entries(raw ?? {}))
  } catch {
    return new Map()
  }
}
export function saveLikes(map) {
  try {
    localStorage.setItem(LIKE_KEY, JSON.stringify(Object.fromEntries(map)))
  } catch {
    /* 存不了就算了 */
  }
}
