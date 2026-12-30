// The functional demonstration: a learner's visit from sign-up to a saved result, in a real browser.
import assert from 'node:assert/strict'
import { BASE, signUp, start, watch } from './harness.mjs'

const { browser, close } = await start()
const problems = []
const done = (text) => console.log(`ok  ${text}`)
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  watch(page, problems)

  await page.goto(`${BASE}/lab`)
  await page.waitForURL('**/signin')
  done('the lab is closed to visitors without an account')

  await signUp(page)
  assert.match(await page.locator('.source').innerText(), /Simulated data/)
  done('sign-up opens a private session, labelled as simulated')

  const fact = async (label) => parseFloat((await page.locator('.facts > div', { has: page.locator(`dt:text-is("${label}")`) }).locator('dd').innerText()).replace('−', '-'))
  await page.getByRole('button', { name: /First impulse/ }).click()
  await page.locator('.power-start').click()
  await page.locator('.steps li[data-state="now"]', { hasText: 'one metre' }).waitFor()
  const before = await fact('x')
  await page.keyboard.down('ArrowUp')
  await page.locator('.steps li[data-state="now"]', { hasText: 'Press Stop' }).waitFor({ timeout: 15000 })
  await page.keyboard.up('ArrowUp')
  assert.ok((await fact('x')) - before > 0.9)
  await page.keyboard.press('Escape')
  await page.getByText('Exercise complete. Well done.').waitFor()
  done('first exercise completed with the keyboard')

  await page.getByRole('button', { name: 'All exercises' }).click()
  await page.locator('.exercise-list li[data-done="true"]', { hasText: 'First impulse' }).waitFor()
  done('result saved and shown')

  await page.getByRole('button', { name: /Name the joints/ }).click()
  await page.locator('.power-start').click()
  for (const [label, value] of [['Shoulder', 40], ['Elbow', 60], ['Wrist', 30]]) {
    await page.getByRole('slider', { name: new RegExp(label) }).fill(String(value))
    await page.waitForTimeout(300)
  }
  await page.getByText('Exercise complete. Well done.').waitFor({ timeout: 15000 })
  done('arm exercise completed with the sliders')

  const heading = await fact('Heading')
  const left = await page.getByRole('button', { name: 'Turn left' }).boundingBox()
  await page.mouse.move(left.x + 20, left.y + 20)
  await page.mouse.down()
  await page.waitForTimeout(900)
  await page.mouse.up()
  await page.waitForTimeout(500)
  assert.ok((await fact('Heading')) > heading + 10)
  done('drive pad works with a pointer')

  await page.locator('.arm').getByRole('button', { name: 'Tip', exact: true }).click()
  const height = await fact('Tool height')
  const up = await page.getByRole('button', { name: 'Tip up' }).boundingBox()
  await page.mouse.move(up.x + 20, up.y + 20)
  await page.mouse.down()
  await page.waitForTimeout(700)
  await page.mouse.up()
  await page.waitForTimeout(600)
  assert.ok((await fact('Tool height')) > height + 0.03)
  done('tip pad moves the tool with inverse kinematics')

  const fps = await page.evaluate(() => new Promise((resolve) => {
    let n = 0
    const t0 = performance.now()
    const tick = (t) => (n++, t - t0 < 3000 ? requestAnimationFrame(tick) : resolve(Math.round((n * 1000) / (t - t0))))
    requestAnimationFrame(tick)
  }))
  console.log(`    ${fps} frames per second in the lab on this machine`)

  await page.reload()
  await page.locator('.power-start:not([disabled])').waitFor()
  assert.ok((await fact('Heading')) > heading + 10)
  done('reload returns to the same robot, with the motors off')

  const second = await context.newPage()
  await second.goto(`${BASE}/lab`)
  await page.getByText('The lab is open in another window').waitFor()
  await second.close()
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.locator('.power-start:not([disabled])').waitFor()
  done('one learner, one robot: a second window takes over')

  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL(`${BASE}/`)
  await page.goto(`${BASE}/lab`)
  await page.waitForURL('**/signin')
  await page.getByLabel('Email').fill('nobody@example.test')
  await page.getByLabel('Password').fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByText('Email or password is not correct.').waitFor()
  done('sign-out closes the lab, and a wrong password is explained')
  assert.deepEqual([...new Set(problems)], [])
  done('no console errors or warnings')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await close()
}
process.exit()
