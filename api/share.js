// Vercel 伺服器函式：雲端版的 POST /api/share（共同飼主同步、用寵物 ID 匯入），和本機開發共用 server/shareApi.js
// 需要在 Vercel 專案接上 Redis（Upstash），環境變數見 .env.example
import { handleShare } from '../server/shareApi.js'

export default function handler(req, res) {
  return handleShare(req, res, process.env, () => req.body)
}
