import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { defineConfig, loadEnv } from 'vite'
import { consultApi } from './server/consultApi.js'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // 第三個參數 '' 會讀入所有變數（含 ANTHROPIC_API_KEY），只給伺服器端用；
  // 前端只拿得到 VITE_ 開頭的變數，所以金鑰不會被打包進網頁
  const env = loadEnv(mode, process.cwd(), '')
  // npm run phone:https：用自簽憑證開 HTTPS，手機上才能用麥克風語音輸入
  const https = mode === 'https'
  return {
    plugins: [react(), consultApi(env), ...(https ? [basicSsl()] : [])],
  }
})
