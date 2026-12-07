// AI 照片標籤推薦 POST /api/tags
// 前端送來 1～2 張縮小過的照片（影片會先截一張畫面），AI 只能從標籤庫裡挑 6～10 個
// 本機：掛在 Vite 開發伺服器（見 consultApi.js 的外掛）；雲端：api/tags.js
import Anthropic from '@anthropic-ai/sdk'
import { TAG_DB } from '../src/pages/communityData.js'
import { accessOk, readBody } from './consultApi.js'

// 看圖挑標籤是簡單的工作，用小而快的模型就夠，費用也低很多
const MODEL = 'claude-haiku-5-5'
const MAX_IMAGES = 2
const MAX_IMAGE_B64 = 1_500_000 // 一張縮小後的照片大約 30～80 KB，這裡留很多餘裕
const ALLOWED = new Set(TAG_DB)

const SYSTEM = `你是寵物社群 App「毛日子」的 hashtag 推薦器。使用者要發布毛孩的照片，請看照片內容，從下面的【標籤庫】挑出 6～10 個最適合的標籤。

挑選原則：
- 只能從【標籤庫】挑，字要完全一樣（包含 #），不可以自己造新標籤。
- 依序考慮：是貓還是狗 → 看得出來的品種或毛色（不確定就不要選品種）→ 動作或姿勢 → 有沒有家人或主人一起入鏡 → 場景（室內、公園、海邊…）→ 給人的感覺（可愛、療癒、帥氣…）。
- 畫作、插畫、手繪、卡通、AI 繪圖裡的貓狗也算：一樣依畫面內容推薦，並加上一個繪畫類的標籤（例如 #插畫、#毛孩畫像、#AI繪圖）。
- 照片裡看不出來的事不要選，例如看不出性別就不要選 #小男生／#小女生。
- 盡量挑滿 6 個以上；只有畫面裡完全沒有任何動物時，才回傳空陣列。

只輸出一行 JSON，不要任何其他文字，格式：{"tags":["#標籤1","#標籤2"]}

【標籤庫】
${TAG_DB.join(' ')}`

export async function handleTags(req, res, env = {}, getBody = () => readBody(req)) {
  const json = (status, obj) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(obj))
  }
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  if (!accessOk(req, env.CONSULT_ACCESS_CODE)) return json(401, { error: '需要通行碼', needCode: true })

  let images
  try {
    const raw = await getBody()
    const body = typeof raw === 'string' ? JSON.parse(raw) : raw || {}
    images = (Array.isArray(body.images) ? body.images : []).slice(0, MAX_IMAGES)
    if (!images.length) throw new Error('沒有照片')
    for (const img of images) {
      if (img?.media_type !== 'image/jpeg' || typeof img.data !== 'string' || img.data.length > MAX_IMAGE_B64) throw new Error('照片格式錯誤')
    }
  } catch (err) {
    return json(400, { error: err?.message || '請求格式錯誤' })
  }

  try {
    const client = new Anthropic(env.ANTHROPIC_API_KEY ? { apiKey: env.ANTHROPIC_API_KEY } : {})
    const msg = await client.messages.create({
      model: MODEL,
      // 挑標籤不需要深入思考：關掉思考，回答快又省；上限留寬一點，避免回答被截斷（之前 400 不夠，複雜的畫作會沒有結果）
      thinking: { type: 'disabled' },
      max_tokens: 1000,
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [
        {
          role: 'user',
          content: [
            ...images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.media_type, data: img.data } })),
            { type: 'text', text: '請推薦這篇貼文的標籤。' },
          ],
        },
      ],
    })
    const text = msg.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('')
    if (msg.stop_reason === 'max_tokens') console.error('[tags] 回答被截斷', msg.usage)
    const match = text.match(/\{[\s\S]*\}/)
    const picked = match ? JSON.parse(match[0]).tags : []
    // 再過濾一次：只留標籤庫裡真的有的，去掉重複，最多 10 個
    const tags = [...new Set((Array.isArray(picked) ? picked : []).map((t) => String(t).trim()))].filter((t) => ALLOWED.has(t)).slice(0, 10)
    return json(200, { tags })
  } catch (err) {
    console.error('[tags]', err?.status ?? '', err?.message)
    const status = err instanceof Anthropic.RateLimitError ? 429 : 502
    return json(status, { error: status === 429 ? '現在使用的人太多了，請稍後再試' : 'AI 暫時無法分析照片' })
  }
}
