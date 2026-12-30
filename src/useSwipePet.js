// 左右滑動切換寵物（紀錄頁、諮詢頁共用；日常頁有自己的拖曳翻頁）
import { useRef } from 'react'
import { getPets } from './petStore.js'

// 從這些地方開始滑不算（輸入框、彈出視窗等）
const IGNORE = 'input, textarea, select, [data-no-swipe], [role="dialog"], [role="alertdialog"], .vi-backdrop, .c-modal-backdrop, .confirm-backdrop'

// 記住上一次是往哪邊滑，下一頁出現時用對應方向的滑入動畫
let lastDir = ''
export function consumeSwipeDir() {
  const d = lastDir
  lastDir = ''
  return d
}

export function useSwipePet(petIdx, setPet) {
  const start = useRef(null)
  const onTouchStart = (e) => {
    start.current = null
    if (e.touches.length !== 1 || e.target.closest?.(IGNORE)) return
    const t = e.touches[0]
    start.current = { x: t.clientX, y: t.clientY, at: Date.now() }
  }
  const onTouchEnd = (e) => {
    const s = start.current
    start.current = null
    if (!s) return
    const t = e.changedTouches[0]
    const dx = t.clientX - s.x
    const dy = t.clientY - s.y
    // 要明顯的水平滑動：夠長、比垂直方向多很多、不能太慢
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6 || Date.now() - s.at > 700) return
    const next = petIdx + (dx < 0 ? 1 : -1)
    if (next < 0 || next >= getPets().length) return
    lastDir = dx < 0 ? 'left' : 'right'
    setPet(next)
  }
  return { onTouchStart, onTouchEnd }
}
