import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const require = createRequire(import.meta.url)
const puppeteer = require('puppeteer')
const root = fileURLToPath(new URL('.', import.meta.url)).replaceAll('\\', '/')
const mock = `
  export const db = {}, functions = {};
  export const collection = (database, name) => ({ name });
  export const query = reference => reference;
  export const where = () => ({}), limit = where, doc = where;
  export const updateDoc = () => { throw new Error('Unexpected write'); };
  export const httpsCallable = () => updateDoc;
  export const onSnapshot = (reference, next) => {
    const employee = { id: 'employee-fixture', name: 'Ananya Rao', employeeId: 'SHR-2048', workerId: 'LEGACY-ID',
      contactEmail: 'ananya@example.test', phone: '9000000000', kycStatus: 'approved', isActive: true,
      createdAt: { seconds: 1750000000 }, walletBalance: 120, totalEarnings: 500, completedTasks: 6,
      bankAccount: 'SYNTHETIC-BANK-ONLY', creatorName: 'Test leader', creatorAdminId: 'ADM-2002' };
    window.setEmployee = changes => { Object.assign(employee, changes); next({ docs: [{ id: employee.id, data: () => ({ ...employee }) }] }); };
    window.setEmployee({});
    return () => {};
  };
`
const bundle = await build({
  root, configFile: false, logLevel: 'error',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [{
    name: 'employee-details-fixture', enforce: 'pre',
    resolveId(source) {
      if (source === 'employee-fixture' || source.replaceAll('\\', '/').endsWith('/employee-fixture')) return '\0employee-fixture'
      if (source === './Page.jsx') return `${root}src/pages/WorkerManagement.jsx`
      if (source === './style.css') return `${root}src/index.css`
      if (source.startsWith('firebase/') || source === '../services/firebase') return '\0employee-mock'
    },
    load(id) {
      if (id === '\0employee-mock') return mock
      if (id === '\0employee-fixture') return `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { MemoryRouter } from 'react-router-dom';
        import Page from './Page.jsx';
        import './style.css';
        createRoot(document.getElementById('root')).render(React.createElement(MemoryRouter, null, React.createElement(Page)));
      `
    },
  }],
  build: { write: false, minify: false, lib: { entry: 'employee-fixture', name: 'EmployeeCheck', formats: ['iife'] } },
})
const browser = await puppeteer.launch({ headless: true })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setRequestInterception(true)
  page.on('request', request => request.resourceType() === 'stylesheet'
    ? request.respond({ status: 200, contentType: 'text/css', body: '' })
    : request.url().startsWith('data:') ? request.continue() : request.abort())
  await page.setViewport({ width: 1440, height: 1000 })
  await page.setContent('<div id="root"></div>')
  for (const output of (Array.isArray(bundle) ? bundle : [bundle]).flatMap(result => result.output)) {
    if (output.type === 'chunk') await page.addScriptTag({ content: output.code })
    else if (output.fileName.endsWith('.css')) await page.addStyleTag({ content: String(output.source) })
  }
  const open = async () => {
    await page.click('button[title="Actions"]')
    await page.evaluate(() => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'View Details').click())
    await page.waitForSelector('dialog[open] .employee-id-card')
  }
  await open()
  assert.equal(await page.$eval('.employee-id-card__number strong', node => node.textContent), 'SHR-2048')
  assert.equal(await page.$eval('.employee-id-card__name h2', node => node.textContent), 'Ananya Rao')
  assert.match(await page.$eval('.employee-id-card__verified', node => node.textContent), /Verified/)
  assert.equal(await page.$eval('.employee-id-card__admin', node => node.open), false)
  await page.waitForFunction(() => document.querySelector('.employee-id-card__brand img').naturalWidth > 0)
  for (const [label, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844], ['small-mobile', 320, 640]]) {
    await page.setViewport({ width, height })
    assert.equal(await page.$eval('dialog', node => {
      const bounds = node.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0 && bounds.bottom <= innerHeight && node.scrollWidth <= node.clientWidth;
    }), true)
    assert.equal(await page.$eval('dialog', node => {
      const bounds = node.getBoundingClientRect();
      return Math.abs(bounds.left + bounds.width / 2 - innerWidth / 2) <= 1 && Math.abs(bounds.top + bounds.height / 2 - innerHeight / 2) <= 1;
    }), true, `ID card must be centered on ${label}`)
    await page.screenshot({ path: fileURLToPath(new URL(`../scratch/super-employee-id-${label}.png`, import.meta.url)) })
  }
  await page.click('.employee-id-card__admin summary')
  assert.match(await page.$eval('.employee-id-card__admin', node => node.innerText), /SYNTHETIC-BANK-ONLY/)
  assert.match(await page.$eval('.employee-id-card__admin', node => node.innerText), /INR 120/)
  await page.keyboard.press('Escape')
  await page.waitForSelector('dialog', { hidden: true })
  await page.setViewport({ width: 1440, height: 1000 })
  await page.evaluate(() => window.setEmployee({
    name: 'VeryLongEmployeeNameWithoutAnySpacesToExerciseWrappingOnSmallScreens', employeeId: '', workerId: 'SHR-LEGACY',
    isActive: false, kycStatus: 'pending', photoURL: 'https://example.invalid/missing.png', contactEmail: 'long.contact.address.for.testing@example.test',
  }))
  await open()
  await page.waitForSelector('.employee-id-card__portrait span')
  assert.equal(await page.$eval('.employee-id-card__number strong', node => node.textContent), 'SHR-LEGACY')
  assert.match(await page.$eval('.employee-id-card__status', node => node.textContent), /Paused/)
  await page.setViewport({ width: 320, height: 640 })
  assert.equal(await page.$eval('dialog', node => node.scrollWidth <= node.clientWidth), true)
  await page.click('button[aria-label="Close employee details"]')
  await page.waitForSelector('dialog', { hidden: true })
  assert.deepEqual(errors, [])
  console.log('PASS: Super Admin View Details opens shared ID card; current/legacy IDs, brand asset, missing-photo fallback, long name, status, account details, desktop/mobile fit and Escape/close')
} finally {
  await browser.close()
}