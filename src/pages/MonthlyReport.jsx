import { useState } from 'react'
import './MonthlyReport.css'

// 當月匯表：零食、用藥、特殊狀況次數和體重折線圖（從詳細資料進來）
// 示範用的寵物顯示假資料
function buildMonthlyFake(pet) {
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth()
  const today = now.getDate()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const isDog = pet.species === 'dog'
  // 每 2~3 天量一次體重，緩慢波動
  const catBase = [4.62, 4.6, 4.65, 4.58, 4.55, 4.6, 4.57, 4.52, 4.56, 4.5, 4.53, 4.48]
  const dogBase = [8.1, 8.15, 8.12, 8.2, 8.25, 8.22, 8.3, 8.28, 8.35, 8.32, 8.4, 8.38]
  const base = isDog ? dogBase : catBase
  const weights = []
  for (let d = 1, i = 0; d <= today; d += i % 2 ? 3 : 2, i++) {
    weights.push({ day: d, kg: base[i % base.length] })
  }
  const per = today / 30 // 依目前天數縮放次數
  return {
    month: month + 1,
    today,
    daysInMonth,
    snack: Math.round((isDog ? 52 : 38) * per),
    oral: Math.round((isDog ? 4 : 14) * per),
    topical: Math.round((isDog ? 2 : 8) * per),
    obs: isDog
      ? { 嘔吐: Math.round(1 * per), 咳嗽: Math.round(2 * per) }
      : { 嘔吐: Math.round(3 * per), 咳嗽: Math.round(5 * per) },
    weights,
  }
}

// 自己新增的寵物：從日常紀錄統計這個月的真實次數
function buildMonthly(pet) {
  if (pet.demo) return buildMonthlyFake(pet)
  const now = new Date()
  const r = {
    month: now.getMonth() + 1,
    today: now.getDate(),
    daysInMonth: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(),
    snack: 0, oral: 0, topical: 0, obs: {}, weights: [],
  }
  for (let day = 1; day <= r.today; day++) {
    let rec = null
    try {
      rec = JSON.parse(localStorage.getItem(`${pet.storage}-${now.getFullYear()}-${String(r.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`))
    } catch {
      /* 讀不到就當作沒有 */
    }
    if (!rec) continue
    for (const k of ['snack', 'oral', 'topical']) r[k] += Number(rec[k]) || 0
    for (const [k, on] of Object.entries(rec.obs ?? {})) if (on) r.obs[k] = (r.obs[k] ?? 0) + (Number(rec.obsCount?.[k]) || 1)
    if (Number(rec.weight) > 0) r.weights.push({ day, kg: Number(rec.weight) })
  }
  return r
}

function WeightChart({ data, daysInMonth, month }) {
  const [hover, setHover] = useState(null)
  const W = 300
  const H = 150
  const pad = { l: 34, r: 14, t: 26, b: 22 }
  const kgs = data.map((d) => d.kg)
  const lo = Math.floor((Math.min(...kgs) - 0.05) * 10) / 10
  const hi = Math.ceil((Math.max(...kgs) + 0.05) * 10) / 10
  const ticks = [lo, (lo + hi) / 2, hi]
  const x = (day) => pad.l + ((day - 1) / (daysInMonth - 1)) * (W - pad.l - pad.r)
  const y = (kg) => pad.t + ((hi - kg) / (hi - lo)) * (H - pad.t - pad.b)
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${x(d.day)},${y(d.kg)}`).join('')
  const xTicks = [1, 10, 20, daysInMonth]

  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const vx = ((e.clientX - rect.left) / rect.width) * W
    let best = 0
    data.forEach((d, i) => {
      if (Math.abs(x(d.day) - vx) < Math.abs(x(data[best].day) - vx)) best = i
    })
    setHover(best)
  }

  const h = hover != null ? data[hover] : null
  const tipX = h ? Math.min(Math.max(x(h.day), pad.l + 30), W - pad.r - 30) : 0

  return (
    <>
      <svg
        className="wchart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${month}月體重變化折線圖`}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className="wchart-grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text className="wchart-axis" x={pad.l - 6} y={y(t) + 3.5} textAnchor="end">{t.toFixed(1)}</text>
          </g>
        ))}
        {xTicks.map((d) => (
          <text key={d} className="wchart-axis" x={x(d)} y={H - 6} textAnchor="middle">{month}/{d}</text>
        ))}
        {h && <line className="wchart-cross" x1={x(h.day)} x2={x(h.day)} y1={pad.t} y2={H - pad.b} />}
        <path className="wchart-line" d={path} />
        {data.map((d, i) => (
          <circle key={d.day} className={`wchart-dot ${i === hover ? 'on' : ''}`} cx={x(d.day)} cy={y(d.kg)} r={i === hover ? 5 : 4} />
        ))}
        {h && (
          <g className="wchart-tip" transform={`translate(${tipX},${y(h.kg) - 12})`}>
            <rect x="-30" y="-17" width="60" height="18" rx="6" />
            <text y="-4.5" textAnchor="middle">{month}/{h.day} · {h.kg.toFixed(2)}</text>
          </g>
        )}
      </svg>
      <div className="sr-only">
        <table>
          <caption>{month}月體重（kg）</caption>
          <tbody>
            {data.map((d) => (
              <tr key={d.day}><th>{month}/{d.day}</th><td>{d.kg}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

export default function MonthlyReport({ pet }) {
  const [r] = useState(() => buildMonthly(pet))
  const last = r.weights.at(-1)?.kg
  const diff = last - r.weights[0]?.kg
  const obsKeys = [...new Set(['嘔吐', '咳嗽', ...Object.keys(r.obs)])] // 這個月記過的自填項目也列出來

  return (
    <div className="report">
      <p className="report-range">
        {pet.name}・{r.month}/1 – {r.month}/{r.today}
        {r.today < r.daysInMonth && '・統計至今日'}
      </p>

      <h3 className="report-h3">餵食與用藥</h3>
      <div className="report-tiles">
        <div className="report-tile t-yellow"><small>零食</small><b>{r.snack}</b><span>次</span></div>
        <div className="report-tile t-coral"><small>內服藥</small><b>{r.oral}</b><span>次</span></div>
        <div className="report-tile t-coral"><small>外用藥</small><b>{r.topical}</b><span>次</span></div>
      </div>

      <h3 className="report-h3">特殊狀況</h3>
      <ul className="report-obs">
        {obsKeys.map((k) => (
          <li key={k}><span>{k}</span><b>{r.obs[k] ?? 0}</b> 次</li>
        ))}
      </ul>

      <h3 className="report-h3">
        體重變化
        {last && (
          <span className="report-delta">
            {last.toFixed(2)} kg（{diff > 0 ? '+' : ''}{diff.toFixed(2)}）
          </span>
        )}
      </h3>
      {last ? <WeightChart data={r.weights} daysInMonth={r.daysInMonth} month={r.month} /> : <p className="report-range">這個月還沒有體重紀錄</p>}
    </div>
  )
}
