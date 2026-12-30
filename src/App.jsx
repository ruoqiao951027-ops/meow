import { lazy, Suspense, useCallback, useState } from 'react'
import { Link, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import TabBar from './components/TabBar.jsx'
import Splash from './Splash.jsx'
import Records from './pages/Records.jsx'
import History, { PetHealth } from './pages/History.jsx'
// 諮詢頁含整份皇家商品資料，點進去才載入，首頁開得比較快
const Consult = lazy(() => import('./pages/Consult.jsx'))
import Community from './pages/Community.jsx'
import Settings from './pages/Settings.jsx'
import { usePets } from './petStore.js'
import { useAutoSync, useSyncState } from './petSync.js'

// 日常、紀錄、諮詢都需要至少一隻寵物
function NeedPet({ children }) {
  if (usePets().length) return children
  return (
    <div className="no-pet">
      <p>還沒有寵物資料</p>
      <Link to="/settings">到設定新增寵物</Link>
    </div>
  )
}

export default function App() {
  // 每次打開 App 先播開場畫面；底下的頁面同時載入
  const [splash, setSplash] = useState(true)
  const hideSplash = useCallback(() => {
    document.documentElement.classList.remove('booting')
    setSplash(false)
  }, [])
  useAutoSync(useLocation().pathname)
  const { version } = useSyncState() // 收到共同飼主的更新時換 key，頁面會重新讀取資料
  return (
    <div className="app">
      {splash && <Splash onDone={hideSplash} />}
      {/* 手機橫放時才會顯示（見 index.css） */}
      <div className="rotate-tip" role="alert" aria-live="polite">
        <span className="rotate-tip-icon" aria-hidden="true">📱</span>
        請把手機轉回直向
      </div>
      <main className="content">
        <Routes>
          <Route path="/" element={<Navigate to="/records" replace />} />
          <Route path="/records" element={<NeedPet><Records key={version} /></NeedPet>} />
          <Route path="/records/health" element={<NeedPet><PetHealth key={version} /></NeedPet>} />
          <Route path="/history" element={<NeedPet><History key={version} /></NeedPet>} />
          <Route
            path="/consult"
            element={
              <Suspense fallback={null}>
                <NeedPet><Consult key={version} /></NeedPet>
              </Suspense>
            }
          />
          <Route path="/community" element={<Community />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </main>
      <TabBar />
    </div>
  )
}