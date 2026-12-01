import { NavLink } from 'react-router-dom'
import { useHasUnread } from '../consultStore.js'

// 五張不同顏色的書籤，從底部的「書邊」露出來；目前所在的分頁會往上抽出一點
const tabs = [
  { to: '/records', label: '日常', icon: '📝', color: '#fbc4b6' },
  { to: '/history', label: '紀錄', icon: '📋', color: '#fde588' },
  { to: '/consult', label: '諮詢', icon: '💬', color: '#93e2f0' },
  { to: '/community', label: '社群', icon: '🐾', color: '#c6ecb2' },
  { to: '/settings', label: '設定', icon: '⚙️', color: '#dccbf2' },
]

export default function TabBar() {
  // 在別的分頁時 AI 回答好了 → 諮詢書籤亮小紅點
  const unread = useHasUnread()
  return (
    <nav className="tabbar" aria-label="主要分頁">
      {tabs.map((t) => {
        const dot = t.to === '/consult' && unread
        return (
          <NavLink key={t.to} to={t.to} className="tab" style={{ '--c': t.color }} aria-label={dot ? `${t.label}（有新回答）` : undefined}>
            <span className="tab-icon" aria-hidden="true">{t.icon}</span>
            <span className="tab-label">{t.label}</span>
            {dot && <span className="tab-dot" aria-hidden="true" />}
          </NavLink>
        )
      })}
    </nav>
  )
}
