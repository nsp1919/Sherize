import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const require = createRequire(import.meta.url)
const puppeteer = require('puppeteer')
const mock = `
  export const db = {}, auth = {}, functions = {};
  const user = { uid: 'fixture-client' };
  export const useAuth = () => ({ user, currentUser: user });
  export const useClientPaymentsVisible = () => true;
  export default function AuthenticatedAudio() { return null; }
  export const collection = (database, name) => ({ name });
  export const query = reference => reference;
  export const where = () => ({}), limit = where;
  export const doc = (database, collectionName, id) => ({ id, name: collectionName });
  export const getDoc = async () => ({ exists: () => false });
  export const getDocs = async () => ({ docs: [], empty: true });
  export const getCountFromServer = async () => ({ data: () => ({ count: 0 }) });
  export const onSnapshot = (reference, next) => {
    if (reference.name === 'platform_settings') {
      window.setClientPaymentsVisible = value => next({ exists: () => true, data: () => ({ clientPaymentsVisible: value }) });
      window.setClientPaymentsVisible(true);
    } else next({ docs: [] });
    return () => {};
  };
  export const serverTimestamp = () => 'fixture-time';
  const save = async data => {
    if (window.rejectSave) throw new Error('Fixture save failed');
    window.saved.push(data);
    return { data: { success: true } };
  };
  export const httpsCallable = () => save;
  export const addDoc = (reference, data) => save(data);
  export const updateDoc = () => { throw new Error('Unexpected write'); };
  export const deleteDoc = updateDoc, setDoc = updateDoc, writeBatch = updateDoc;
`

const browser = await puppeteer.launch({ headless: true })
try {
  for (const [portal, component] of [
    ['client_portal', 'Campaigns'], ['super_admin_portal', 'TaskManagement'],
  ]) {
    const root = fileURLToPath(new URL(`../${portal}/`, import.meta.url)).replaceAll('\\', '/')
    const bundle = await build({
      root, configFile: false, logLevel: 'error',
      define: { 'process.env.NODE_ENV': JSON.stringify('production') },
      plugins: [{
        name: 'campaign-dates-fixture', enforce: 'pre',
        resolveId(source) {
          if (source === 'dates-fixture' || source.replaceAll('\\', '/').endsWith('/dates-fixture')) return '\0dates-fixture'
          if (source === './Page.jsx') return `${root}src/pages/${component}.jsx`
          if (source === './style.css') return `${root}src/index.css`
          if (source.startsWith('firebase/') || /(?:services\/firebase|contexts?\/AuthContext|hooks\/usePlatformSettings|components\/AuthenticatedAudio)$/.test(source)) return '\0dates-mock'
        },
        load(id) {
          if (id === '\0dates-mock') return mock
          if (id === '\0dates-fixture') return `
            import React from 'react';
            import { createRoot } from 'react-dom/client';
            import Page from './Page.jsx';
            import './style.css';
            window.saved = [];
            createRoot(document.getElementById('root')).render(React.createElement(Page));
          `
        },
      }],
      build: { write: false, minify: false, lib: { entry: 'dates-fixture', name: 'DateCheck', formats: ['iife'] } },
    })
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setRequestInterception(true)
    page.on('request', request => request.resourceType() === 'stylesheet'
      ? request.respond({ status: 200, contentType: 'text/css', body: '' }) : request.abort())
    await page.setViewport({ width: 1440, height: 1000 })
    await page.setContent('<div id="root"></div>')
    for (const output of (Array.isArray(bundle) ? bundle : [bundle]).flatMap(result => result.output)) {
      if (output.type === 'chunk') await page.addScriptTag({ content: output.code })
      else if (output.fileName.endsWith('.css')) await page.addStyleTag({ content: String(output.source) })
    }
    const open = async () => {
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => /(?:Create|New) Campaign/.test(button.textContent)))
      await page.evaluate(() => [...document.querySelectorAll('button')].find(button => /(?:Create|New) Campaign/.test(button.textContent)).click())
      await page.waitForSelector('form input[type="date"]')
      const requiredCount = await page.$$eval('form [required]', inputs => inputs.length)
      for (let index = 0; index < requiredCount; index++) {
        await page.evaluate(index => {
          const input = document.querySelectorAll('form [required]')[index];
          const prototype = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
          setter.call(input, input.type === 'number' ? (input.placeholder === '10000' ? '10000' : '100') : 'Campaign date fixture');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }, index)
      }
    }
    const dates = async (start, end) => {
      for (const [index, value] of [start, end].entries()) {
        await page.evaluate((index, value) => {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          const inputs = document.querySelectorAll('form input[type="date"]');
          setter.call(inputs[index], value);
          inputs[index].dispatchEvent(new Event('input', { bubbles: true }));
        }, index, value)
      }
    }
    await open()
    await dates('2028-03-01', '2028-02-29')
    assert.equal(await page.$eval('form', form => form.checkValidity()), false, `${portal}: reversed dates blocked`)
    await page.evaluate(() => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    await page.waitForFunction(() => document.body.textContent.includes('End date cannot be before start date.'))
    assert.equal(await page.evaluate(() => window.saved.length), 0)
    for (const [zone, start, end] of [
      ['Asia/Kolkata', '2028-02-29', '2028-02-29'],
      ['America/Los_Angeles', '2028-02-29', '2028-03-10'],
      ['UTC', '', ''],
    ]) {
      await page.emulateTimezone(zone)
      await dates(start, end)
      assert.equal(await page.$eval('form', form => form.checkValidity()), true)
      await page.click('form button[type="submit"]')
      await page.waitForSelector('form', { hidden: true })
      const saved = await page.evaluate(() => window.saved.at(-1))
      assert.equal(saved.startDate, start, `${portal}: ${zone} start`)
      assert.equal(saved.endDate, end, `${portal}: ${zone} end`)
      await open()
      assert.deepEqual(await page.$$eval('form input[type="date"]', inputs => inputs.map(input => input.value)), ['', ''])
    }
    await dates('2028-02-29', '2028-03-10')
    await page.evaluate(() => { window.rejectSave = true })
    await page.click('form button[type="submit"]')
    await page.waitForFunction(() => document.body.textContent.includes('Fixture save failed'))
    assert.deepEqual(await page.$$eval('form input[type="date"]', inputs => inputs.map(input => input.value)), ['2028-02-29', '2028-03-10'])
    if (portal === 'super_admin_portal') {
      await page.evaluate(() => { window.rejectSave = false; window.setClientPaymentsVisible(false) })
      await page.waitForSelector('form input[type="number"]', { hidden: true })
      assert.doesNotMatch(await page.$eval('form', form => form.innerText), /Payout per Lead/)
      assert.equal(await page.$eval('form', form => form.checkValidity()), true)
      await page.click('form button[type="submit"]')
      await page.waitForSelector('form', { hidden: true })
      assert.equal(await page.evaluate(() => window.saved.at(-1).payout), 0)
      assert.equal(await page.evaluate(() => window.saved.at(-1).unpriced), true)
      await open()
      assert.equal(await page.$('form input[type="number"]'), null)
      await page.evaluate(() => window.setClientPaymentsVisible(true))
      await page.waitForSelector('form input[type="number"]')
      assert.equal(await page.$eval('form', form => form.checkValidity()), false)
      console.log('PASS: Super Admin payment-off creation hides payout and ignores stale amounts; re-enabled payments require payout')
    }
    for (const [label, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844]]) {
      await page.setViewport({ width, height })
      await page.$eval('form input[type="date"]', input => input.scrollIntoView({ block: 'center' }))
      assert.equal(await page.$$eval('form input[type="date"]', inputs => inputs.every(input => {
        const bounds = input.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth && bounds.width >= 160;
      })), true, `${portal}: ${label} dates fit`)
      await page.screenshot({ path: fileURLToPath(new URL(`../scratch/${portal}-campaign-dates-${label}.png`, import.meta.url)) })
    }
    assert.deepEqual(errors, [])
    await page.close()
    console.log(`PASS: ${portal} date payload, invalid range, same-day/leap dates, timezone stability, optional dates, reset, failed-save retention and desktop/mobile fit`)
  }
} finally {
  await browser.close()
}