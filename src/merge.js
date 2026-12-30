// 三方合併：base 是上次同步的內容，比對後就知道是誰改了什麼，兩支手機各記各的也不會互相蓋掉
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export function eq(a, b) {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]))
  if (!isObj(a) || !isObj(b)) return false
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => eq(a[k], b[k]))
}

function mergeList(base, local, remote) {
  // 三餐打勾這種固定格子：逐格合併
  if ([...local, ...remote].every((x) => typeof x === 'boolean')) {
    return Array.from({ length: Math.max(local.length, remote.length) }, (_, i) => merge3(base?.[i], local[i], remote[i]))
  }
  // 紀錄清單：以對方的為底，加上我新增的、拿掉我刪除的
  const has = (list, x) => list.some((y) => eq(x, y))
  const b = Array.isArray(base) ? base : []
  const kept = remote.filter((x) => !(has(b, x) && !has(local, x)))
  const added = local.filter((x) => !has(b, x) && !has(remote, x))
  const out = [...added, ...kept]
  // 有日期的清單維持新的在前
  return out.every((x) => typeof x?.date === 'string') ? out.sort((x, y) => y.date.localeCompare(x.date)) : out
}

export function merge3(base, local, remote, key) {
  // 零食次數：兩個人各記的要加起來（就算數字剛好一樣）；沒有比較基準時取大的，避免重複計算
  if (key === 'snack' && typeof local === 'number' && typeof remote === 'number') {
    return typeof base === 'number' ? Math.max(0, local + remote - base) : Math.max(local, remote)
  }
  // 兩邊一樣就不用合併；但物件和 base 不同時要往下看，裡面可能有兩邊各加一次的零食
  if (eq(local, remote) && (!isObj(local) || base === undefined || eq(base, local))) return local
  if (eq(base, local)) return remote
  if (eq(base, remote)) return local
  if (isObj(local) && isObj(remote)) {
    const out = {}
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const v = merge3(base?.[k], local[k], remote[k], k)
      if (v !== undefined) out[k] = v
    }
    return out
  }
  if (Array.isArray(local) && Array.isArray(remote)) return mergeList(base, local, remote)
  // 一邊刪除、一邊修改：以刪除為準
  if (local === undefined || remote === undefined) return undefined
  // 第一次合併：有填的優先
  if (base === undefined) return remote || local
  return local
}
