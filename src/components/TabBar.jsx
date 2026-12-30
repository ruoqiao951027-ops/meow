import { NavLink } from 'react-router-dom'
import { useHasUnread } from '../consultStore.js'

// 五張灰色書籤，顏色一路延伸到畫面最底；目前所在的分頁變深紅色、往上抽出一點
const tabs = [
  { to: '/records', label: '日常', icon: '📝' },
  { to: '/history', label: '紀錄', icon: '📋' },
  { to: '/consult', label: '諮詢', icon: '💬' },
  { to: '/community', label: '社群', icon: '🐾' },
  { to: '/settings', label: '設定', icon: '⚙️' },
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
            <span className="tab-icon" aria-hidden="true">{t.icon}</span>
            <span className="tab-label">{t.label}</span>
            {dot && <span className="tab-dot" aria-hidden="true" />}
          </NavLink>
        )
      })}
    </nav>
  )
}
