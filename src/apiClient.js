// 呼叫自己的後端（/api/...）：雲端版有設通行碼時，第一次用輸入一次，之後記在這支手機上
const CODE_KEY = 'meow-access-code'

const readCode = () => {
  try {
    return localStorage.getItem(CODE_KEY) || ''
  } catch {
    return ''
  }
}
const saveCode = (c) => {
  try {
    if (c) localStorage.setItem(CODE_KEY, c)
    else localStorage.removeItem(CODE_KEY)
  } catch {
    /* 存不了就每次輸入 */
  }
}

// 送出 JSON；通行碼不對或還沒輸入時問一次，對了就記住。回傳 fetch 的 Response
// quiet：背景自動執行時用，不跳出輸入視窗
export async function apiPost(path, body, signal, { quiet = false } = {}) {
  const post = (code) =>
    fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(code && { 'X-Access-Code': code }) },
      body: JSON.stringify(body),
      signal,
    })
  let res = await post(readCode())
  if (res.status === 401 && !quiet) {
    const code = window.prompt(readCode() ? '通行碼不正確，請重新輸入：' : '請輸入通行碼（只要輸入一次）：')?.trim()
    if (!code) throw new Error('需要通行碼才能使用這個功能。')
    res = await post(code)
    saveCode(res.status === 401 ? '' : code)
    if (res.status === 401) throw new Error('通行碼不正確，下次可以再輸入一次。')
  }
  return res
}
