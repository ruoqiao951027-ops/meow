import { useEffect } from 'react'

// 手機最上面（時間、電量那一條）的底色：跟著目前畫面最上方的顏色換，看起來像背景一路延伸上去。
// 疊在上面的畫面（開場、跳出來的整頁、放大看照片）優先，關掉後換回底下那頁的顏色
const layers = [] // 疊在上面的，最後一個在最上面
let page = '#f8d9de'

const apply = () => {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', layers.at(-1)?.color ?? page)
}

const PINK = '#f8d9de' // 和左上角色塊（--p-red2）同色
const TOPS = { '/': PINK, '/records': PINK, '/history': PINK, '/consult': PINK, '/settings': '#f5f5f7' } // 其他頁最上方是白色

export function usePageTopColor(pathname, hasPets) {
  useEffect(() => {
    const path = pathname.replace(/(.)\/+$/, '$1')
    page = !hasPets && path !== '/settings' ? '#ffffff' : TOPS[path] ?? '#ffffff'
    apply()
  }, [pathname, hasPets])
}

export function useTopColor(color) {
  useEffect(() => {
    const layer = { color }
    layers.push(layer)
    apply()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      apply()
    }
  }, [color])
}
