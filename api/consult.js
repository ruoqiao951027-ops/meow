// Vercel 伺服器函式：雲端版的 POST /api/consult，和本機開發共用 server/consultApi.js
// 需要在 Vercel 專案的 Environment Variables 設定：
//   ANTHROPIC_API_KEY    AI 服務金鑰
//   CONSULT_ACCESS_CODE  通行碼（第一次使用 AI 功能時輸入）
import { handleConsult } from '../server/consultApi.js'

export default function handler(req, res) {
  // Vercel 會先把 JSON body 解析好放在 req.body
  return handleConsult(req, res, process.env, () => req.body)
}
