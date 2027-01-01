import { useTopColor } from './topColor.js'
import { useEffect, useState } from 'react'
import catIcon from './assets/main_icon.webp' // 由 main_icon.PNG 縮小而來，底色和開場背景相同
import dogIcon from './assets/main_icon_2.webp' // 由 main_icon_2.jpg 縮小而來，大小、底色和貓的那張一樣
import { getPets } from './petStore.js'
import './Splash.css'

// 開場畫面：滿版淡粉紅、貓咪或狗狗月曆圖、App 名稱與副標，小肉球從「毛」跳到「子」再跳出畫面
const SHOW_MS = 3000 // 動畫播完後開始淡出
const FADE_MS = 450

function PawIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 512 512" aria-hidden="true">
      <ellipse cx="256" cy="330" rx="104" ry="86" />
      <ellipse cx="148" cy="222" rx="38" ry="50" transform="rotate(-18 148 222)" />
      <ellipse cx="214" cy="158" rx="38" ry="52" transform="rotate(-6 214 158)" />
      <ellipse cx="298" cy="158" rx="38" ry="52" transform="rotate(6 298 158)" />
      <ellipse cx="364" cy="222" rx="38" ry="50" transform="rotate(18 364 222)" />
    </svg>
  )
}

const LOAD_WAIT_MS = 1500 // 字體和圖片最多等這麼久，網路慢也不會一直卡在開場

// 只養貓出現貓、只養狗出現狗；兩種都有（或還沒新增寵物）就每次打開輪流
const LAST_KEY = 'splash-last'
function pickSpecies() {
  const kinds = new Set(getPets().map((p) => (p.species === 'dog' ? 'dog' : 'cat')))
  if (kinds.size === 1) return [...kinds][0]
  try {
    return localStorage.getItem(LAST_KEY) === 'cat' ? 'dog' : 'cat'
  } catch {
    return 'cat'
  }
}

// 等圖片和標題用的字體下載好（避免動畫播到一半才出現或換字型，看起來像卡住）
function assetsReady(mainIcon) {
  const img = new Image()
  img.src = mainIcon
  const load = Promise.allSettled([
    img.decode(),
    document.fonts?.load('700 46px "LXGW WenKai TC"', '毛日子'),
    document.fonts?.load('400 17px "LXGW WenKai TC"', '日日有紀錄，天天有溫度'),
  ])
  return Promise.race([load, new Promise((r) => setTimeout(r, LOAD_WAIT_MS))])
}

export default function Splash({ onDone }) {
  useTopColor('#f8d9de')
  const [species] = useState(pickSpecies)
  const mainIcon = species === 'dog' ? dogIcon : catIcon
  const [ready, setReady] = useState(false)
  const [leaving, setLeaving] = useState(false)

  // 字體和圖片好了才開始播放與計時
  useEffect(() => {
    let alive = true
    try {
      localStorage.setItem(LAST_KEY, species)
    } catch {
      /* 存不了就每次都出現貓 */
    }
    assetsReady(mainIcon).then(() => requestAnimationFrame(() => alive && setReady(true)))
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      alive = false
      document.body.style.overflow = prev
    }
  }, [mainIcon, species])

  useEffect(() => {
    if (!ready) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const t1 = setTimeout(() => setLeaving(true), reduce ? 1200 : SHOW_MS)
    const t2 = setTimeout(onDone, (reduce ? 1200 : SHOW_MS) + FADE_MS)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [ready, onDone])

  // 點一下可以直接跳過
  const skip = () => {
    setLeaving(true)
    setTimeout(onDone, FADE_MS)
  }

  return (
    <div className={`splash ${ready ? 'is-ready' : ''} ${leaving ? 'is-leaving' : ''}`} onClick={skip} role="presentation">
      <img className="splash-icon" src={mainIcon} width="1200" height="789" alt="" />
      <h1 className="splash-title" aria-label="毛日子">
        <span aria-hidden="true">毛</span>
        <span aria-hidden="true">日</span>
        <span aria-hidden="true">子</span>
        {/* 外層負責左右移動，內層負責上下跳與擠壓 */}
        <span className="splash-hop" aria-hidden="true">
          <span className="splash-hop-y">
            <PawIcon className="splash-hop-paw" />
          </span>
        </span>
      </h1>
      <p className="splash-sub">日日有紀錄，天天有溫度</p>
    </div>
  )
}
