// 使用者個人資料：暱稱之後會在「設定」分頁輸入，這裡先提供預設值與讀寫方法
const NICK_KEY = 'meow-nickname'
export const DEFAULT_NICKNAME = '年糕與Stacey'

export function getNickname() {
  try {
    return localStorage.getItem(NICK_KEY)?.trim() || DEFAULT_NICKNAME
  } catch {
    return DEFAULT_NICKNAME
  }
}

export function setNickname(name) {
  try {
    localStorage.setItem(NICK_KEY, name.trim())
  } catch {
    /* 存不了就算了 */
  }
}
