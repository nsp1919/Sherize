import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const require = createRequire(import.meta.url)
const puppeteer = require('puppeteer')
const root = fileURLToPath(new URL('.', import.meta.url))
const fixture = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { CampaignDetailsModal } from './src/pages/TaskManagement.jsx';
  import './src/index.css';
  createRoot(document.getElementById('root')).render(React.createElement(CampaignDetailsModal, {
    campaign: { id: 'fixture', name: 'Retry schedule check', status: 'active', leadCount: 3, payout: 0 },
    onClose: () => {}
  }));
`
const mock = `
  export const db = {}, functions = {};
  export const useAuth = () => ({});
  export const collection = (database, name) => ({ name });
  export const query = reference => reference;
  export const where = () => ({});
  export const doc = (database, collectionName, id) => ({ id });
  export const getDoc = async reference => ({ exists: () => reference.id === 'worker-one', data: () => ({ fullName: 'Assigned employee', employeeId: 'SHR-1234' }) });
  export const httpsCallable = () => () => { throw new Error('No writes allowed in this fixture'); };
  export const updateDoc = httpsCallable, deleteDoc = httpsCallable, addDoc = httpsCallable,
    setDoc = httpsCallable, getDocs = httpsCallable, writeBatch = httpsCallable,
    serverTimestamp = httpsCallable, getCountFromServer = httpsCallable, limit = where;
  const future = { toDate: () => new Date(Date.now() + 90061000) };
  const due = { toDate: () => new Date(Date.now() - 60000) };
  const past = { toDate: () => new Date(Date.now() - 3600000) };
  export const onSnapshot = (reference, next, fail) => {
    if (reference.name === 'task_assignments') window.failAssignments = () => fail(new Error('Fixture failure'));
    const rows = reference.name === 'campaign_leads' ? [
      { id: 'future', name: 'Callback lead', phone: '0000000000', email: 'fixture@example.invalid', taskId: 'task', status: 'requeue_pending', requeueReason: 'callback', requeueAfter: future },
      { id: 'due', name: 'Overdue lead', phone: '0000000001', taskId: 'task', status: 'requeue_pending', requeueReason: 'no_answer', requeueAfter: due },
      { id: 'pending', name: 'Pending lead', phone: '0000000002', taskId: 'task', status: 'pending' },
      { id: 'qa-rejected', name: 'QA rejected lead', phone: '0000000003', taskId: 'task', status: 'requeue_pending', requeueReason: 'qa_rejected', requeueAfter: future, rejectedAt: past, lastOutcomeAt: due }
    ] : reference.name === 'tasks' ? [
      { id: 'task', taskCode: 'TSK-TEST', status: 'pending_team_leader' },
      { id: 'assigned-task', taskCode: 'TSK-ASSIGNED', status: 'active', createdAt: past, distributedAt: due },
    ] : reference.name === 'task_assignments' ? [
      { id: 'assignment-one', taskId: 'assigned-task', userId: 'worker-one', status: 'active', assignedAt: due, tatDeadline: future },
      { id: 'assignment-two', taskId: 'assigned-task', userId: 'deleted-worker', employeeId: 'SHR-5678', status: 'in_progress', assignedAt: due, tatDeadline: future },
      { id: 'old-attempt', taskId: 'assigned-task', userId: 'old-worker', employeeId: 'SHR-OLD', status: 'revoked' },
    ] : [];
    next({ docs: rows.map(row => ({ id: row.id, data: () => row })) });
    return () => {};
  };
`
const bundle = await build({
  root,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [{
    name: 'retry-schedule-fixture',
    enforce: 'pre',
    resolveId(source) {
      if (source === 'retry-fixture' || source.replaceAll('\\', '/').endsWith('/retry-fixture')) return '\0retry-fixture'
      if (source === './src/pages/TaskManagement.jsx') return `${root.replaceAll('\\', '/')}src/pages/TaskManagement.jsx`
      if (source === './src/index.css') return `${root.replaceAll('\\', '/')}src/index.css`
      if (source.startsWith('firebase/') || source === '../services/firebase' || source === '../contexts/AuthContext') return '\0retry-mock'
    },
    load(id) {
      if (id === '\0retry-fixture') return fixture
      if (id === '\0retry-mock') return mock
    },
    transform(code, id) {
      if (id.replaceAll('\\', '/').endsWith('/src/pages/TaskManagement.jsx')) return `${code}\nexport { CampaignDetailsModal };`
    },
  }],
  build: { write: false, minify: false, lib: { entry: 'retry-fixture', name: 'RetryCheck', formats: ['iife'] } },
})
const browser = await puppeteer.launch({ headless: true })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', request => request.resourceType() === 'stylesheet'
    ? request.respond({ status: 200, contentType: 'text/css', body: '' }) : request.abort())
  await page.setContent('<div id="root"></div>')
  for (const output of (Array.isArray(bundle) ? bundle : [bundle]).flatMap(result => result.output)) {
    if (output.type === 'chunk') await page.addScriptTag({ content: output.code })
    else if (output.fileName.endsWith('.css')) await page.addStyleTag({ content: String(output.source) })
  }
  await page.waitForSelector('tbody tr')
  await page.waitForFunction(() => document.querySelector('[aria-label="Task TSK-ASSIGNED"]')?.textContent.includes('Assigned employee (SHR-1234)'))
  const assignedText = await page.$eval('[aria-label="Task TSK-ASSIGNED"]', element => element.textContent)
  assert.match(assignedText, /Assigned employee \(SHR-1234\).*Assigned/)
  assert.match(assignedText, /SHR-5678.*In progress/)
  assert.doesNotMatch(assignedText, /SHR-OLD|worker-one|deleted-worker/)
  assert.match(await page.$eval('[aria-label="Task TSK-TEST"]', element => element.textContent), /No current assignee/)
  assert.match(assignedText, /Created:.*Distributed:/, 'task created/distributed dates must render on the subtask card')
  assert.match(assignedText, /Deadline:/, 'assignment deadline must render alongside the assigned date')
  assert.equal(await page.$$eval('tbody tr', rows => rows.length), 4)
  const statusText = await page.$eval('tbody tr td:nth-child(2)', cell => cell.textContent)
  assert.match(statusText, /RETRY QUEUED.*Callback.*1d/)
  assert.match(await page.$eval('tbody tr:nth-child(2) td:nth-child(2)', cell => cell.textContent), /Due now.*waiting for scheduler/)
  assert.equal(await page.$eval('tbody tr:nth-child(3) td:nth-child(2)', cell => cell.textContent), 'AWAITING TEAM LEADER')
  assert.match(await page.$eval('tbody tr:nth-child(4) td:nth-child(2)', cell => cell.textContent), /Rejected/, 'qa_rejected requeue must show the reject decision, not the original call time')
  for (const [label, width, height] of [['desktop', 1440, 1000], ['tablet', 782, 900], ['mobile', 390, 844]]) {
    await page.setViewport({ width, height, deviceScaleFactor: 1 })
    const metrics = await page.$eval('[aria-label="Uploaded leads"]', region => {
      const cell = region.querySelector('tbody tr td:nth-child(2)')
      region.scrollLeft = cell.offsetLeft - region.querySelector('table').offsetLeft
      const bounds = region.getBoundingClientRect()
      const retry = cell.getBoundingClientRect()
      return { accessible: getComputedStyle(region).overflowX === 'auto',
        fits: retry.left >= bounds.left && retry.right <= bounds.right,
        pageFits: document.documentElement.scrollWidth <= innerWidth,
        cellsFit: [...cell.querySelectorAll('*')].every(child => child.scrollWidth <= child.clientWidth || getComputedStyle(child).display === 'inline') }
    })
    assert.deepEqual(metrics, { accessible: true, fits: true, pageFits: true, cellsFit: true }, label)
    await page.screenshot({ path: fileURLToPath(new URL(`../scratch/retry-schedule-${label}.png`, import.meta.url)), fullPage: true })
  }
  assert.deepEqual(errors, [])
  await page.evaluate(() => window.failAssignments())
  await page.waitForSelector('[role="alert"]')
  assert.match(await page.$eval('[aria-label="Task TSK-ASSIGNED"]', element => element.textContent), /Assigned employees could not be loaded/)
  console.log('PASS: assigned employees visible before leads are claimed, multiple assignees, employee IDs, missing profile fallback, revoked exclusion and load errors')
  console.log('PASS: retry reason, scheduled time, overdue state, pending state and desktop/tablet/mobile scroll visibility; no live data accessed')
} finally {
  await browser.close()
}