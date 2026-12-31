import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const portal = fileURLToPath(new URL('.', import.meta.url))
const isolated = mkdtempSync(join(tmpdir(), 'team-leader-build-'))

try {
  for (const entry of ['src', 'public', 'index.html', 'package.json', 'vite.config.js']) {
    cpSync(join(portal, entry), join(isolated, entry), { recursive: true })
  }
  symlinkSync(join(portal, 'node_modules'), join(isolated, 'node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir')
  const build = spawnSync(process.execPath, [join(portal, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: isolated,
    stdio: 'inherit',
  })
  if (build.error) throw build.error
  assert.equal(build.status, 0, 'Portal must build without sibling repositories')
  console.log('Standalone production build passed without sibling repositories.')
} finally {
  rmSync(isolated, { recursive: true, force: true })
}