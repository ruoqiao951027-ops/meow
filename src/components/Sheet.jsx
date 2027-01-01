import { useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import PageHead from './PageHead.jsx'
import { useOverlay } from '../useOverlay.js'
import { useTopColor } from '../topColor.js'

// 跳出來的整頁：全 App 只有這一種（白底、標題置中、右上角 ✕、沒有下方導引列）。
// 有自己網址的頁面（詳細資料、新增紀錄）直接用 PageHead，長得一樣
// backClose={false}：從別頁用網址直接打開的（例如詳細資料 → 寵物設定），返回本來就會回到那一頁
export default function Sheet({ label, title = label, onClose, className = '', backClose = true, children }) {
  const box = useRef(null)
  // 疊了好幾層時（例如喜歡的內容 → 放大照片），Esc 只關最上面那層
  const isTop = useCallback(() => [...document.querySelectorAll('[role="dialog"]')].at(-1) === box.current, [])
  useOverlay(onClose, isTop, backClose)
  useTopColor('#ffffff')
  return createPortal(
    <div ref={box} className={`page-sheet ${className}`} role="dialog" aria-modal="true" aria-label={label}>
      <PageHead title={title} onClose={onClose} />
      {children}
    </div>,
    document.body,
  )
}
