// Screenshots: node e2e/shots.mjs <folder> [landing|lab] [width height]
import { mkdirSync } from 'node:fs'
import { BASE, signUp, start, watch } from './harness.mjs'

const [out = '../docs/screenshots', what = 'all', w = '1440', h = '860'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const { browser, close } = await start()
const problems = []
const size = { width: Number(w), height: Number(h) }
try {
  const page = await browser.newPage({ viewport: size, hasTouch: size.width < 900 })
  watch(page, problems)
  const shot = (name) => page.screenshot({ path: `${out}/${name}-${w}.png` })
  if (what !== 'lab') {
    await page.goto(BASE)
    await page.locator('.stage[data-ready="true"]').waitFor()
    await page.mouse.move(size.width * 0.6, size.height * 0.4)
    await page.waitForTimeout(1500)
    await shot('landing-0')
    const count = await page.locator('[data-shot]').count()
    for (let i = 1; i < count; i++) {
      await page.evaluate((n) => {
        const s = document.querySelectorAll('[data-shot]')[n]
        const top = s.getBoundingClientRect().top + scrollY
        scrollTo(0, innerWidth < 900 ? top + s.offsetHeight - innerHeight : top + (s.offsetHeight - innerHeight) / 2)
      }, i)
      await page.waitForTimeout(1500)
      await shot(`landing-${i}`)
    }
  }
  if (what !== 'landing') {
    await page.goto(`${BASE}/signup`)
    await page.waitForTimeout(800)
    await shot('signup')
    await signUp(page)
    await page.waitForTimeout(1500)
    await shot('lab-room')
    await page.locator('.power-start').click()
    const tab = async (name) => size.width < 700 && page.locator('.tabs').getByRole('button', { name }).click()
    await tab('Drive')
    await page.keyboard.down('w')
    await page.waitForTimeout(1500)
    await page.keyboard.up('w')
    await shot('lab-drive')
    await tab('Exercise')
    await page.getByRole('button', { name: /Reach a point/ }).click()
    await tab('Arm')
    await page.getByRole('button', { name: 'Level' }).click()
    await page.getByRole('button', { name: 'Follow' }).click()
    await page.waitForTimeout(2600)
    await shot('lab-follow')
    await tab('Sensors')
    await page.getByRole('button', { name: 'Top', exact: true }).click()
    await page.waitForTimeout(2000)
    await shot('lab-top')
  }
} finally {
  await close()
}
console.log(problems.length ? [...new Set(problems)].join('\n') : 'no console problems')
process.exit()
