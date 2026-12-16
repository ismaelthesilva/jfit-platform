// Starts the API and the frontend dev server together: `npm run dev` from the repo root.
// Self-hosted mode with local files in ./data (gitignored). Ctrl+C stops both.
//   API      http://localhost:3000   (node api/server.js)
//   Frontend http://localhost:5173   (vite, proxies /api to the API)
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = path.join(root, 'data')
mkdirSync(dataDir, { recursive: true })

const apiEnv = {
  ...process.env,
  DATA_DIR: process.env.DATA_DIR || dataDir,
  RP_ID: process.env.RP_ID || 'localhost',
  ORIGIN: process.env.ORIGIN || 'http://localhost:5173'
}

const procs = [
  ['api', spawn('npm', ['start'], { cwd: path.join(root, 'api'), env: apiEnv, stdio: 'inherit' })],
  ['web', spawn('npm', ['run', 'dev'], { cwd: path.join(root, 'frontend'), env: process.env, stdio: 'inherit' })]
]

let stopping = false
function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const [, p] of procs) if (!p.killed) p.kill('SIGTERM')
  setTimeout(() => process.exit(code), 500)
}
for (const [name, p] of procs) {
  p.on('exit', (code) => {
    if (!stopping) console.error(`\n[dev] ${name} exited (${code ?? 'signal'}); stopping the other one.`)
    stop(code || 0)
  })
}
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
