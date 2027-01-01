// 示範寵物（Stacey、年糕）的假資料；使用者自己新增的寵物一律從空白開始
import { DOG } from './pages/historyDogData.js'
import * as CAT from './pages/historyCatData.js'

const CAT_SEED = {
  checkups: CAT.CHECKUPS, vaccines: CAT.VACCINES, visits: CAT.VISITS, diseases: CAT.DISEASES,
  meds: CAT.MEDS, injuries: CAT.INJURIES, others: CAT.OTHERS, births: CAT.BIRTHS, spay: CAT.SPAY,
}
const seedOf = (pet) => (pet.species === 'dog' ? DOG : CAT_SEED)

export const seedList = (pet, name) => (pet.demo ? seedOf(pet)[name] : null) ?? []

// 結紮資料：null 是沒有結紮（或沒填），有結紮但沒有細節時是空物件
export function spayOf(pet) {
  if (pet.neutered !== 'yes') return null
  return pet.demo ? seedOf(pet).spay : {}
}
