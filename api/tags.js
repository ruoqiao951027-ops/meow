// Vercel 伺服器函式：雲端版的 POST /api/tags（AI 照片標籤推薦），和本機開發共用 server/tagsApi.js
// 使用和諮詢相同的環境變數：ANTHROPIC_API_KEY、CONSULT_ACCESS_CODE
import { handleTags } from '../server/tagsApi.js'

export default function handler(req, res) {
  // Vercel 會先把 JSON body 解析好放在 req.body
  return handleTags(req, res, process.env, () => req.body)
}
