import { lazy, Suspense, useCallback, useState } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import TabBar from './components/TabBar.jsx'
import Splash from './Splash.jsx'
import Records from './pages/Records.jsx'
import History from './pages/History.jsx'
// 諮詢頁含整份皇家商品資料，點進去才載入，首頁開得比較快
const Consult = lazy(() => import('./pages/Consult.jsx'))
import Community from './pages/Community.jsx'
import Settings from './pages/Settings.jsx'

export default function App() {
  // 每次打開 App 先播開場畫面；底下的頁面同時載入
  const [splash, setSplash] = useState(true)
  const hideSplash = useCallback(() => {
    document.documentElement.classList.remove('booting')
    setSplash(false)
  }, [])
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
          <Route path="/records" element={<Records />} />
          <Route path="/history" element={<History />} />
          <Route
            path="/consult"
            element={
              <Suspense fallback={null}>
                <Consult />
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