import { NavLink } from 'react-router-dom'
import { useHasUnread } from '../consultStore.js'
// 手繪圖示（由 assets 裡 4000px 的原圖去背、縮小而來）：off 是沒選到的白線版，on 是選到的彩色版
import routineOff from '../assets/tab-routine-off.webp'
import routineOn from '../assets/tab-routine-on.webp'
import recordOff from '../assets/tab-record-off.webp'
import recordOn from '../assets/tab-record-on.webp'
import consultOff from '../assets/tab-consult-off.webp'
import consultOn from '../assets/tab-consult-on.webp'
import socialOff from '../assets/tab-social-off.webp'
import socialOn from '../assets/tab-social-on.webp'
import settingOff from '../assets/tab-setting-off.webp'
import settingOn from '../assets/tab-setting-on.webp'

// 五張灰色書籤，顏色一路延伸到畫面最底；目前所在的分頁變深紅色、往上抽出一點
const tabs = [
  { to: '/records', label: '日常', off: routineOff, on: routineOn },
  { to: '/history', label: '紀錄', off: recordOff, on: recordOn },
  { to: '/consult', label: '諮詢', off: consultOff, on: consultOn },
  { to: '/community', label: '社群', off: socialOff, on: socialOn },
  { to: '/settings', label: '設定', off: settingOff, on: settingOn },
]

export default function TabBar() {
  // 在別的分頁時 AI 回答好了 → 諮詢書籤亮小紅點
  const unread = useHasUnread()
  return (
    <nav className="tabbar" aria-label="主要分頁">
      {tabs.map((t) => {
        const dot = t.to === '/consult' && unread
        return (
          <NavLink key={t.to} to={t.to} className="tab" aria-label={dot ? `${t.label}（有新回答）` : undefined}>
            {/* 兩張疊在一起、切換透明度：不會閃一下才載入 */}
            <span className="tab-icon" aria-hidden="true">
              <img className="off" src={t.off} alt="" draggable="false" />
              <img className="on" src={t.on} alt="" draggable="false" />
            </span>
            <span className="tab-label">{t.label}</span>
            {dot && <span className="tab-dot" aria-hidden="true" />}
          </NavLink>
        )
      })}
    </nav>
  )
}
