import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

if (process.argv.includes('--rules')) {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  assert.match(host || '', /^127\.0\.0\.1:\d+$/, 'Local Firestore emulator required');
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, deleteDoc, terminate, setLogLevel } = await import('firebase/firestore');
  setLogLevel('silent');
  const clients = [];
  const client = role => {
    const app = initializeApp({ projectId: 'demo-human-bpo', apiKey: 'demo-only' }, `updates-${role || 'guest'}`);
    const database = getFirestore(app);
    const options = role ? { mockUserToken: { sub: `fixture-${role}`, user_id: `fixture-${role}`, role } } : undefined;
    connectFirestoreEmulator(database, '127.0.0.1', Number(host.split(':')[1]), options);
    clients.push({ app, database });
    return database;
  };
  try {
    const guest = client();
    const worker = client('worker');
    const admin = client('super_admin');
    const developer = client('developer');
    const regularAdmin = client('admin');
    const policy = { enabled: true, latestBuild: 8, minimumBuild: 6, message: 'Update Sherize' };
    const ref = database => doc(database, 'app_config', 'android_update');
    const denied = operation => assert.rejects(operation, error => error.code === 'permission-denied');
    await setDoc(ref(admin), policy);
    assert.deepEqual((await getDoc(ref(guest))).data(), policy);
    assert.deepEqual((await getDoc(ref(worker))).data(), policy);
    for (const database of [guest, worker, regularAdmin]) {
      await denied(setDoc(ref(database), { ...policy, enabled: false }));
      await denied(deleteDoc(ref(database)));
    }
    for (const bad of [
      { minimumBuild: 9 }, { minimumBuild: -1 }, { latestBuild: 8.5 },
      { latestBuild: 2100000001 }, { enabled: 'true' }, { message: 'x'.repeat(301) },
      { privateData: 'must-not-be-public' }, { latestBuild: 0, minimumBuild: 0 },
    ]) await denied(setDoc(ref(admin), { ...policy, ...bad }));
    await denied(setDoc(ref(developer), { ...policy, minimumBuild: 99 }));
    await denied(setDoc(doc(admin, 'app_config', 'credit'), { text: 'Not allowed' }));
    await denied(getDoc(doc(guest, 'platform_settings', 'main')));
    await setDoc(ref(developer), { ...policy, enabled: false });
    assert.equal((await getDoc(ref(guest))).data().enabled, false);
    await deleteDoc(ref(admin));
    assert.equal((await getDoc(ref(guest))).exists(), false);
    console.log('PASS: public update reads, role restrictions, schema validation, rollback/delete, protected settings unchanged');
  } finally {
    await Promise.all(clients.map(async ({ app, database }) => { await terminate(database); await deleteApp(app); }));
  }
} else {
  const { build } = await import('vite');
  const require = createRequire(import.meta.url);
  const puppeteer = require('puppeteer');
  const root = fileURLToPath(new URL('./', import.meta.url)).replaceAll('\\', '/');
  const bundle = await build({
    root, configFile: false, logLevel: 'error',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    plugins: [{ name: 'updates-fixture', enforce: 'pre',
      resolveId(source) {
        if (source === 'updates-fixture' || source.replaceAll('\\', '/').endsWith('/updates-fixture')) return '\0updates-fixture';
        if (source === './UpdateSettings.jsx') return `${root}src/components/AndroidUpdateSettings.jsx`;
        if (source === './style.css') return `${root}src/index.css`;
        if (source.startsWith('firebase/') || source.endsWith('services/firebase')) return '\0updates-mock';
      },
      load(id) {
        if (id === '\0updates-fixture') return `
          import React from 'react'; import { createRoot } from 'react-dom/client';
          import Settings from './UpdateSettings.jsx'; import './style.css';
          window.saved = []; window.confirmations = []; window.confirmResult = true;
          window.confirm = message => { window.confirmations.push(message); return window.confirmResult; };
          createRoot(document.getElementById('root')).render(React.createElement(Settings));
        `;
        if (id === '\0updates-mock') return `
          export const db = {};
          export const doc = (db, collection, id) => collection + '/' + id;
          export const onSnapshot = (reference, next, error) => {
            window.updateNext = next; window.updateError = error;
            next({ data: () => undefined }); return () => {};
          };
          export const setDoc = async (reference, data) => {
            if (window.rejectSave) throw new Error('Fixture rejection');
            window.saved.push({ reference, data });
          };
        `;
      },
    }],
    build: { write: false, minify: false, lib: { entry: 'updates-fixture', name: 'UpdatesCheck', formats: ['iife'] } },
  });
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', request => request.resourceType() === 'stylesheet'
      ? request.respond({ status: 200, contentType: 'text/css', body: '' }) : request.abort());
    await page.setViewport({ width: 1280, height: 900 });
    await page.setContent('<div id="root" style="padding:24px"></div>');
    for (const output of (Array.isArray(bundle) ? bundle : [bundle]).flatMap(result => result.output)) {
      if (output.type === 'chunk') await page.addScriptTag({ content: output.code });
      else if (output.fileName.endsWith('.css')) await page.addStyleTag({ content: String(output.source) });
    }
    await page.waitForSelector('#android-latest-build');
    assert.equal(await page.$eval('input[type=checkbox]', input => input.checked), false);
    const input = async (selector, value) => page.evaluate((selector, value) => {
      const element = document.querySelector(selector);
      const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    }, selector, value);
    const save = async () => {
      await page.click('button[type=submit]');
      await page.waitForFunction(() => !document.querySelector('fieldset').disabled);
    };
    await input('#android-latest-build', '8');
    await page.click('input[type=checkbox]');
    await input('#android-update-message', ' Please update Sherize. ');
    await save();
    assert.deepEqual(await page.evaluate(() => window.saved.at(-1)), {
      reference: 'app_config/android_update',
      data: { enabled: true, latestBuild: 8, minimumBuild: 0, message: 'Please update Sherize.' },
    });
    assert.equal(await page.evaluate(() => window.confirmations.length), 0);
    await input('#android-minimum-build', '7');
    await page.evaluate(() => { window.confirmResult = false; });
    await save();
    assert.equal(await page.evaluate(() => window.saved.length), 1);
    await page.evaluate(() => { window.confirmResult = true; });
    await save();
    assert.equal(await page.evaluate(() => window.saved.at(-1).data.minimumBuild), 7);
    for (const [selector, value] of [['#android-minimum-build', '9'], ['#android-minimum-build', '6.5'], ['#android-minimum-build', '']]) {
      await input(selector, value);
      assert.equal(await page.$eval('form', form => form.checkValidity()), false);
      await page.$eval('form', form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      await page.waitForFunction(() => document.body.textContent.includes('Enter whole build numbers'));
      assert.equal(await page.evaluate(() => window.saved.length), 2);
    }
    await input('#android-minimum-build', '7');
    await page.evaluate(() => { window.rejectSave = true; });
    await save();
    await page.waitForFunction(() => document.body.textContent.includes('Could not save Android'));
    assert.equal(await page.$eval('#android-minimum-build', element => element.value), '7');
    await page.evaluate(() => { window.rejectSave = false; });
    await page.click('input[type=checkbox]');
    const confirmations = await page.evaluate(() => window.confirmations.length);
    await save();
    assert.equal(await page.evaluate(() => window.saved.at(-1).data.enabled), false);
    assert.equal(await page.evaluate(() => window.confirmations.length), confirmations);
    for (const width of [1280, 390]) {
      await page.setViewport({ width, height: 900 });
      assert.equal(await page.$$eval('input[type=number], textarea, button', elements => elements.every(element => {
        const bounds = element.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth;
      })), true, `Controls fit at ${width}px`);
      await page.screenshot({ path: fileURLToPath(new URL(`../scratch/android-updates-${width}.png`, import.meta.url)), fullPage: true });
    }
    await page.evaluate(() => window.updateError(new Error('Fixture load failure')));
    await page.waitForSelector('[role=alert]');
    assert.equal(await page.$('button[type=submit]'), null);
    await page.click('button');
    await page.waitForSelector('#android-latest-build');
    assert.deepEqual(errors, []);
    console.log('PASS: disabled defaults, optional/mandatory saves, confirmation cancellation, invalid builds, failed-save retention, rollback, load retry and desktop/mobile layout');
  } finally {
    await browser.close();
  }
}