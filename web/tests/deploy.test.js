import { readFileSync } from 'node:fs'
import config from '../vite.config.js'

test('nginx sends the content security policy that the browser tests ran under', () => {
  const nginx = readFileSync('../docker/nginx.conf', 'utf8')
  expect(nginx).toContain(`"${config.preview.headers['Content-Security-Policy']}"`)
})
