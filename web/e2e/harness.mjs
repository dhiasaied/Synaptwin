// Starts a throwaway gateway (empty database, own ports) and the built site, then opens Edge or Chrome.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const WEB = 5450
const GATEWAY = 5451
export const BASE = `http://localhost:${WEB}`
const webDir = fileURLToPath(new URL('..', import.meta.url))
const gatewayDir = fileURLToPath(new URL('../../gateway', import.meta.url))
const venv = join(gatewayDir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')

async function reachable(url) {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`${url} did not start`)
}

export async function start(env = {}) {
  const run = (cmd, args, cwd, extra) => spawn(cmd, args, { cwd, env: { ...process.env, ...extra }, stdio: process.env.DEBUG ? 'inherit' : 'ignore' })
  const children = [
    run(existsSync(venv) ? venv : 'python', ['-m', 'synaptwin_gateway'], gatewayDir, {
      SYNAPTWIN_PORT: String(GATEWAY), SYNAPTWIN_ALLOWED_ORIGINS: BASE,
      SYNAPTWIN_DATABASE: join(mkdtempSync(join(tmpdir(), 'synaptwin-')), 'e2e.db'), ...env,
    }),
    run(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(WEB)], webDir, { SYNAPTWIN_GATEWAY: `http://127.0.0.1:${GATEWAY}` }),
  ]
  const stop = () => children.forEach((c) => c.kill())
  process.on('exit', stop)
  await Promise.all([reachable(`http://127.0.0.1:${GATEWAY}/api/health`), reachable(BASE)])
  const options = { headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] }
  const browser = await chromium.launch({ channel: 'msedge', ...options }).catch(() => chromium.launch({ channel: 'chrome', ...options }))
  return { browser, close: async () => { await browser.close(); stop() } }
}

export function watch(page, problems) {
  page.on('pageerror', (e) => problems.push(`error: ${e.message}`))
  page.on('console', (m) => {
    // Expected: /api/me answers 401 before signing in, and React Three Fiber still uses THREE.Clock.
    if (['error', 'warning'].includes(m.type()) && !/401|THREE.Clock/.test(m.text())) problems.push(`${m.type()}: ${m.text()}`)
  })
}

export async function signUp(page) {
  await page.goto(`${BASE}/signup`)
  await page.getByLabel('Name').fill('Test Learner')
  await page.getByLabel('Email').fill(`learner-${Date.now()}@example.test`)
  await page.getByLabel('Password').fill('only-for-tests-123')
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.waitForURL('**/lab')
  await page.locator('.power-start:not([disabled])').waitFor()
}
