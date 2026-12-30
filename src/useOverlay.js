import { useEffect } from 'react'
import { useBackClose } from './useBackClose.js'

const always = () => true

// 蓋在畫面上的視窗共用：按 Esc 或手機「返回」關閉，開著的時候背後的頁面不捲動
export function useOverlay(onClose, isTop = always, backClose = true) {
  useBackClose(onClose, backClose)
  useEffect(() => {
    // 正在用輸入法選字時，Esc 是取消選字，不關視窗
    const onKey = (e) => e.key === 'Escape' && !e.isComposing && isTop() && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose, isTop])
}
