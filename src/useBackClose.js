import { useEffect, useRef } from 'react'

// 按手機「返回」時只關掉最上面那一頁，不離開原本的分頁。
// 做法：每打開一頁，就在瀏覽紀錄裡多放一筆「同網址」的紀錄（state.sheet＝這時疊了幾頁）；
// 按返回只會退掉這一筆。用 ✕ 或存檔關掉的，也會把多放的那一筆收回來，返回才不會按了沒反應
const open = [] // 現在開著的頁面，最後一個在最上面
let settling = 0
const depth = () => window.history.state?.sheet ?? 0

// 紀錄比開著的頁面多：收回多的（關掉了、重新整理過，或從別頁退回來）
const settle = () => {
  const extra = depth() - open.length
  if (extra > 0) window.history.go(-extra)
}

window.addEventListener('popstate', () => {
  if (depth() === 0) window.history.scrollRestoration = 'auto'
  if (depth() < open.length) open.slice(depth()).reverse().forEach((page) => page.close())
  else settle()
})
settle()

// enabled：頁面本身就有自己的網址時不用（返回本來就會離開它）
export function useBackClose(onClose, enabled = true) {
  const latest = useRef(onClose)
  useEffect(() => {
    latest.current = onClose
  }, [onClose])
  useEffect(() => {
    if (!enabled) return
    const page = { close: () => latest.current() }
    open.push(page)
    if (depth() < open.length) {
      window.history.scrollRestoration = 'manual' // 關掉時背後的頁面停在原位，不要被瀏覽器捲動
      window.history.pushState({ ...window.history.state, sheet: open.length }, '')
    }
    return () => {
      open.splice(open.indexOf(page), 1)
      // 等一下再收：關掉一頁又馬上打開另一頁時，直接沿用同一筆；兩頁同時關掉時只收一次，才不會退過頭
      clearTimeout(settling)
      settling = setTimeout(settle)
    }
  }, [enabled])
}
