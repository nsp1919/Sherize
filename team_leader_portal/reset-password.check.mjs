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
  import { Dashboard } from './src/App.jsx';
  import './src/index.css';
  window.resetCalls = [];
  window.revokeCalls = [];
  window.employeeLookupCalls = [];
  window.assignmentCalls = [];
  window.campaignCalls = [];
  window.directFirestoreWrites = [];
  window.directUserReads = [];
  window.failNextCampaignImport = true;
  window.holdEmployeeLookup = true;
  window.uuidSequence = 0;
  if (!crypto.randomUUID) crypto.randomUUID = () =>
    '00000000-0000-4000-8000-' + String(++window.uuidSequence).padStart(12, '0');
  createRoot(document.getElementById('root')).render(
    React.createElement(Dashboard, {
      profile: { uid: 'manager-test', role: 'team_leader' },
      onError: message => { document.getElementById('error').textContent = message; }
    })
  );
`
const firebaseMock = `
  export const auth = { currentUser: { uid: 'manager-test' } }, db = {}, functions = {};
  export const onAuthStateChanged = () => () => {};
  export const signInWithEmailAndPassword = () => {};
  export const signOut = () => {};
  export const collection = (database, name) => ({ name });
  export const doc = (...args) => args[0]?.name ? { name: args[0].name, id: args[1] || 'generated-doc' } : { name: args[1], id: args[2] };
  export const getDoc = async reference => {
    if (reference?.name === 'users') window.directUserReads.push(reference.id);
    return { exists: () => false, data: () => ({}) };
  };
  export const where = (field, operator, value) => ({ field, operator, value });
  export const limit = value => ({ limit: value });
  export const query = (reference, ...filters) => ({ ...reference, filters });
  export const serverTimestamp = () => ({ seconds: 1750000000 });
  export const getCountFromServer = async reference => ({ data: () => ({ count: reference.name === 'campaign_leads' ? 3 : 0 }) });
  export const getDocs = async reference => {
    const rows = reference.name === 'campaign_leads' ? [
      { id: 'unassigned-1', campaignId: 'campaign-1', status: 'pending', name: 'CSV One', phone: '9000000001' },
      { id: 'unassigned-2', campaignId: 'campaign-1', status: 'pending', name: 'CSV Two', phone: '9000000002' },
      { id: 'unassigned-3', campaignId: 'campaign-1', status: 'pending', name: 'CSV Three', phone: '9000000003' },
    ] : [];
    const docs = rows.filter(row => (reference.filters || []).filter(filter => filter.field).every(({ field, operator, value }) =>
      operator === 'in' ? value.includes(row[field]) : row[field] === value
    )).map(row => ({ id: row.id, ref: { name: reference.name, id: row.id }, data: () => row }));
    return { docs, empty: docs.length === 0, forEach: callback => docs.forEach(callback) };
  };
  const directWrite = operation => (...args) => {
    window.directFirestoreWrites.push({ operation, args });
    return Promise.reject(new Error('Unexpected direct Firestore write: ' + operation));
  };
  export const updateDoc = directWrite('updateDoc');
  export const deleteDoc = directWrite('deleteDoc');
  export const addDoc = directWrite('addDoc');
  export const setDoc = directWrite('setDoc');
  export const writeBatch = () => ({
    set: (...args) => window.directFirestoreWrites.push({ operation: 'batch.set', args }),
    update: (...args) => window.directFirestoreWrites.push({ operation: 'batch.update', args }),
    commit: directWrite('batch.commit'),
  });
  const listeners = [];
  const assignments = [
    { id: 'market-attempt', taskId: 'hospital-task', userId: 'market-worker', title: 'Hospital Task', status: 'in_progress', acceptedAt: 1750000000000, totalLeads: 5, leadsProcessed: 1 },
    { id: 'direct-attempt', userId: 'other-team-worker', employeeId: 'SHR-9002', assignedBy: 'other-manager', title: 'Other team task', status: 'active' },
    { id: 'cleanup-attempt', userId: 'market-worker', title: 'Expiry cleanup', status: 'out_of_tat_processing' },
    { id: 'finished-attempt', userId: 'worker-test', assignedBy: 'manager-test', title: 'Finished work', status: 'completed' },
    { id: 'missing-profile', userId: 'deleted-user-uid', assignedBy: 'manager-test', title: 'Deleted employee history', status: 'completed' },
    { id: 'private-history', userId: 'other-team-worker', assignedBy: 'other-manager', title: 'Other leader history', status: 'completed' },
    { id: 'dated-completed', userId: 'worker-test', assignedBy: 'manager-test', title: 'Dated completed task', status: 'completed',
      assignedAt: { toDate: () => new Date('2023-06-05T09:00:00Z') },
      acceptedAt: { toDate: () => new Date('2023-06-05T09:05:00Z') },
      completedAt: { toDate: () => new Date('2023-06-07T17:30:00Z') },
      updatedAt: { toDate: () => new Date('2023-06-07T17:31:00Z') } },
    // acceptedAt uses a plain {seconds} shape (no toDate) to prove formatTime handles serialized Firestore timestamps.
    { id: 'dated-revoked', userId: 'worker-test', assignedBy: 'manager-test', title: 'Dated revoked task', status: 'revoked',
      assignedAt: { toDate: () => new Date('2023-06-10T08:00:00Z') },
      acceptedAt: { seconds: Math.floor(new Date('2023-06-10T08:10:00Z').getTime() / 1000) },
      revokedAt: { toDate: () => new Date('2023-06-12T12:00:00Z') },
      updatedAt: { toDate: () => new Date('2023-06-12T12:01:00Z') } },
    { id: 'campaign-assignment', campaignId: 'campaign-1', taskId: 'campaign-task', userId: 'worker-test', employeeName: 'Test employee', employeeId: 'SHR-1234', status: 'in_progress', assignedAt: { seconds: 1750000000 }, tatDeadline: { seconds: 1750086400 } },
  ];
  const campaigns = [{ id: 'campaign-1', title: 'September Renewal', name: 'September Renewal', campaignCode: 'CMP-2409', clientName: 'Acme Finance', description: 'Call every renewal lead and confirm consent.', payout: 75, status: 'active', leadCount: 3, startDate: '2026-09-24', endDate: '2026-10-15', createdAt: { seconds: 1750000000 } }];
  const campaignLeads = [
    { id: 'campaign-lead-1', campaignId: 'campaign-1', taskId: 'campaign-task', name: 'Lead Alpha', phone: '9876543210', email: 'alpha@example.test', notes: 'Priority renewal', status: 'in_progress', assignedTo: 'worker-test', lockedAt: { seconds: 1750000300 }, createdAt: { seconds: 1750000000 } },
    { id: 'campaign-lead-2', campaignId: 'campaign-1', name: 'Lead Beta', phone: '9876543211', status: 'pending', createdAt: { seconds: 1750000100 } },
  ];
  const campaignTasks = [{ id: 'campaign-task', campaignId: 'campaign-1', title: 'September Renewal', taskCode: 'TSK-4242', status: 'active', distributionMode: 'marketplace', totalSlots: 2, acceptedCount: 1, createdAt: { seconds: 1750000000 }, distributedAt: { seconds: 1750000100 }, publishedAt: { seconds: 1750000200 } }];
  export const onSnapshot = (reference, next) => {
    if (reference.name === 'platform_settings') {
      window.setClientPaymentsVisible = value => next({ exists: () => true, data: () => ({ clientPaymentsVisible: value }) });
      window.setClientPaymentsVisible(true);
      return () => {};
    }
    const notify = () => {
      const rows = reference.name === 'users' ? [{
        id: 'worker-test', name: 'Test employee', employeeId: 'SHR-1234', role: 'worker',
        teamLeaderId: 'manager-test', kycStatus: 'approved'
      }] : reference.name === 'task_assignments' ? assignments
        : reference.name === 'tasks' ? [{ id: 'ready-task', title: 'Ready task', status: 'pending_team_leader', totalLeads: 5 }, ...campaignTasks]
        : reference.name === 'campaigns' ? campaigns
        : reference.name === 'campaign_leads' ? campaignLeads : [];
      next({ docs: rows.filter(row => (reference.filters || []).filter(filter => filter.field).every(({ field, operator, value }) =>
        operator === 'in' ? value.includes(row[field]) : row[field] === value
      )).map(row => ({ id: row.id, data: () => row })) });
    };
    listeners.push(notify);
    notify();
    return () => {};
  };
  export const httpsCallable = (instance, name) => data => {
    if (name === 'syncCampaignLeadCounts') return Promise.resolve({ data: { pendingLeads: 1 } });
    if (name === 'manageTeamCampaign') {
      window.campaignCalls.push(data);
      if (data.action === 'importTaskLeads' && window.failNextCampaignImport) {
        window.failNextCampaignImport = false;
        return new Promise((resolve, reject) => {
          window.rejectCampaignImport = () => reject(new Error('Fixture import interrupted'));
        });
      }
      if (data.action === 'createSubtasks') return Promise.resolve({ data: { created: 7 } });
      return Promise.resolve({ data: { success: true } });
    }
    if (name === 'getTeamLeaderEmployees') {
      if (window.failRoster) return Promise.reject(new Error('Roster unavailable'));
      return Promise.resolve({ data: { employees: [
        { id: 'worker-test', name: 'Test employee', employeeId: 'SHR-1234', teamLeaderId: 'manager-test', kycStatus: 'approved', creatorName: 'Current leader', creatorAdminId: 'ADM-1001' },
        { id: 'shared-worker', name: 'Shared employee', employeeId: 'SHR-5555', teamLeaderId: 'other-manager', kycStatus: 'approved', creatorName: 'Other leader', creatorAdminId: 'ADM-2002', contactEmail: 'shared@example.test' },
      ] } });
    }
    if (name === 'assignEmployeeTask') {
      window.assignmentCalls.push(data);
      const assignment = { id: 'just-assigned', taskId: data.taskId, userId: data.employeeUids[0], title: 'Ready task', status: 'active', assignedBy: 'manager-test', assignedByName: 'Current leader', assignedByAdminId: 'ADM-1001', totalLeads: 5, leadsProcessed: 0 };
      assignment.assignedAt = { toMillis: () => Date.now(), toDate: () => new Date() };
      assignments.push(assignment);
      listeners.forEach(notify => notify());
      window.advanceAssignment = status => {
        assignment.status = status;
        listeners.forEach(notify => notify());
      };
      return Promise.resolve({ data: { success: true } });
    }
    if (name === 'getTaskAssignmentEmployees') {
      window.employeeLookupCalls.push(data);
      if (window.failEmployeeLookup) return Promise.reject(new Error('Lookup unavailable'));
      const employees = [
        { assignmentId: 'market-attempt', employeeName: 'Sai', employeeId: 'SHR-4049' },
        { assignmentId: 'direct-attempt', employeeName: 'Gayatri Avula', employeeId: 'SHR-9002', assignedByName: 'Other leader', assignedByAdminId: 'ADM-2002' },
        { assignmentId: 'cleanup-attempt', employeeName: 'Sai', employeeId: 'SHR-4049' },
      ].filter(employee => data.assignmentIds.includes(employee.assignmentId));
      return new Promise(resolve => {
        window.finishEmployeeLookup = () => {
          window.holdEmployeeLookup = false;
          resolve({ data: { employees } });
        };
        if (!window.holdEmployeeLookup) window.finishEmployeeLookup();
      });
    }
    if (name === 'revokeTaskAssignment') {
      window.revokeCalls.push(data);
      return new Promise((resolve, reject) => {
        window.finishRevoke = () => {
          assignments.find(row => row.id === data.assignmentId).status = 'revoked';
          assignments.push({ id: 'new-attempt', userId: 'new-worker', title: 'New arrival', status: 'active' });
          listeners.forEach(notify => notify());
          resolve({ data: { success: true } });
        };
        window.failRevoke = () => reject(new Error('Test revoke failed'));
      });
    }
    if (name !== 'resetUserPassword') throw new Error('Unexpected callable');
    window.resetCalls.push(data);
    return new Promise((resolve, reject) => {
      window.finishReset = () => resolve({ data: { success: true } });
      window.failReset = () => reject(new Error('Test save failed'));
    });
  };
`

const bundle = await build({
  root,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [{
    name: 'isolated-reset-check',
    enforce: 'pre',
    resolveId(source) {
      if (source.replaceAll('\\', '/').endsWith('/reset-fixture') || source === 'reset-fixture') return '\0reset-fixture'
      if (source.startsWith('firebase/') || source === './firebase' || source === '../services/firebase' || source.replaceAll('\\', '/').endsWith('/team_leader_portal/src/firebase.js')) return '\0firebase-mock'
      if (source === './src/App.jsx') return `${root.replaceAll('\\', '/')}src/App.jsx`
      if (source === './src/index.css') return `${root.replaceAll('\\', '/')}src/index.css`
    },
    load(id) {
      if (id === '\0reset-fixture') return fixture
      if (id === '\0firebase-mock') return firebaseMock
    },
    transform(code, id) {
      if (id.replaceAll('\\', '/').endsWith('/src/App.jsx')) return `${code}\nexport { Dashboard };`
    },
  }],
  build: { write: false, minify: false, lib: { entry: 'reset-fixture', name: 'ResetCheck', formats: ['iife'] } },
})

const browser = await puppeteer.launch({ headless: true })
try {
  const page = await browser.newPage()
  const browserErrors = []
  page.on('pageerror', error => browserErrors.push(error.message))
  page.setDefaultTimeout(10000)
  await page.setRequestInterception(true)
  page.on('request', request => request.resourceType() === 'stylesheet'
    ? request.respond({ status: 200, contentType: 'text/css', body: '' })
    : request.abort())
  await page.setContent('<div id="root"></div><div id="error"></div>')
  for (const output of (Array.isArray(bundle) ? bundle : [bundle]).flatMap(result => result.output)) {
    if (output.type === 'chunk') await page.addScriptTag({ content: output.code })
    else if (output.fileName.endsWith('.css')) await page.addStyleTag({ content: String(output.source) })
  }
  const clickButton = text => page.$$eval('button', (buttons, label) => {
    const button = buttons.find(item => item.textContent.trim() === label)
    if (!button) throw new Error(`Button not found: ${label}`)
    button.click()
  }, text)
  await page.waitForSelector('button[aria-label="Revoke Hospital Task for Employee details unavailable"]')
  assert.equal(await page.$eval('.desk-tabs button:first-child', button => button.getAttribute('aria-label')), 'Employees & Dispatch')
  assert.equal(await page.$eval('.desk-tabs button:first-child', button => button.getAttribute('aria-pressed')), 'true')
  await page.click('button[aria-label="Campaigns"]')
  await page.waitForFunction(() => document.querySelector('.super-admin-campaigns')?.textContent.includes('September Renewal'))
  assert.equal(await page.$('button[title="Delete campaign"]'), null)

  await clickButton('Create New Campaign')
  await page.waitForFunction(() => [...document.querySelectorAll('h2')].some(item => item.textContent === 'Create New Campaign'))
  await page.type('.super-admin-campaigns form input[type="text"]', 'October Retention')
  await page.type('.super-admin-campaigns form input[placeholder="Leave blank for Sherize Direct"]', 'Bright Bank')
  await page.type('.super-admin-campaigns form textarea', 'Confirm renewal, consent, and preferred callback time.')
  await page.type('.super-admin-campaigns form input[type="number"]', '125')
  await page.select('.super-admin-campaigns form select', 'paused')
  await page.evaluate(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    for (const [selector, value] of [['#campaign-start-date', '2026-10-01'], ['#campaign-end-date', '2026-10-31']]) {
      const input = document.querySelector(selector)
      setter.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })
  await clickButton('Create Campaign')
  await page.waitForFunction(() => window.campaignCalls.some(call => call.action === 'createCampaign'))
  assert.deepEqual(await page.evaluate(() => window.campaignCalls.find(call => call.action === 'createCampaign')), {
    action: 'createCampaign',
    campaign: {
      title: 'October Retention', clientName: 'Bright Bank',
      description: 'Confirm renewal, consent, and preferred callback time.',
      payout: 125, status: 'paused', startDate: '2026-10-01', endDate: '2026-10-31',
    },
  })

  await clickButton('Create New Campaign')
  await page.type('.super-admin-campaigns form input[type="text"]', 'Unpriced campaign')
  await page.type('.super-admin-campaigns form input[type="number"]', '99')
  await page.evaluate(() => window.setClientPaymentsVisible(false))
  await page.waitForSelector('.super-admin-campaigns form input[type="number"]', { hidden: true })
  assert.doesNotMatch(await page.$eval('.super-admin-campaigns form', form => form.innerText), /Payout per Lead/)
  await clickButton('Create Campaign')
  await page.waitForFunction(() => window.campaignCalls.filter(call => call.action === 'createCampaign').length === 2)
  assert.equal(await page.evaluate(() => Object.hasOwn(window.campaignCalls.at(-1).campaign, 'payout')), false)
  await clickButton('Create New Campaign')
  assert.equal(await page.$('.super-admin-campaigns form input[type="number"]'), null)
  await page.type('.super-admin-campaigns form input[type="text"]', 'No payout required')
  assert.equal(await page.$eval('.super-admin-campaigns form', form => form.checkValidity()), true)
  await clickButton('Create Campaign')
  await page.waitForFunction(() => window.campaignCalls.filter(call => call.action === 'createCampaign').length === 3)
  await page.evaluate(() => window.setClientPaymentsVisible(true))
  console.log('PASS: Team Leader payment-off creation omits payout, ignores stale amounts and needs no payout input')

  await page.click('button[title="Upload lead sheet CSV"]')
  await page.waitForFunction(() => [...document.querySelectorAll('h2')].some(item => item.textContent === 'Upload Lead Sheet'))
  const csv = 'name,phone,email,notes\nAlpha One,9876543210,alpha@example.test,Priority\nBeta Two,9876543211,,Callback\nGamma Three,9876543212,gamma@example.test,Renewal'
  await page.$eval('.super-admin-campaigns input[type="file"]', (input, contents) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([contents], 'campaign-leads.csv', { type: 'text/csv' }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, csv)
  await page.waitForFunction(() => {
    const text = document.querySelector('.super-admin-campaigns')?.textContent || ''
    return text.includes('Valid leads') && text.includes('Alpha One') && text.includes('Gamma Three')
  })
  assert.match(await page.$eval('.super-admin-campaigns', element => element.textContent), /Alpha One[\s\S]*9876543210[\s\S]*Priority/)
  await page.click('.super-admin-campaigns input[type="number"]', { clickCount: 3 })
  await page.type('.super-admin-campaigns input[type="number"]', '2')
  await page.waitForFunction(() => document.querySelector('.super-admin-campaigns')?.textContent.includes('≈ 2 leads per sub-task'))
  await clickButton('Upload 3 Leads to Campaign')
  await page.waitForFunction(() => typeof window.rejectCampaignImport === 'function' || document.querySelector('.super-admin-campaigns')?.textContent.includes('Upload failed:'))
  const uploadStart = await page.evaluate(() => ({
    rejectReady: typeof window.rejectCampaignImport === 'function',
    text: document.querySelector('.super-admin-campaigns')?.textContent || '',
  }))
  assert.equal(uploadStart.rejectReady, true, uploadStart.text)
  await page.evaluate(() => window.rejectCampaignImport())
  await page.waitForFunction(() => document.querySelector('.super-admin-campaigns')?.textContent.includes('Upload 3 Leads to Campaign'))
  assert.match(await page.$eval('.super-admin-campaigns', element => element.textContent), /Fixture import interrupted/)
  await clickButton('Upload 3 Leads to Campaign')
  await page.waitForFunction(() => document.querySelector('.super-admin-campaigns')?.textContent.includes('Upload Complete!'))
  const importCalls = await page.evaluate(() => window.campaignCalls.filter(call => call.action === 'importTaskLeads'))
  assert.equal(importCalls.length, 3)
  assert.deepEqual(importCalls.map(call => call.leads.length), [2, 2, 1])
  assert.equal(importCalls.every(call => call.leads.length <= 200), true)
  assert.equal(importCalls[0].requestId, importCalls[1].requestId)
  assert.equal(importCalls[0].taskRequestId, importCalls[1].taskRequestId)
  assert.notEqual(importCalls[1].taskRequestId, importCalls[2].taskRequestId)
  assert.equal(importCalls.every(call => call.campaignId === 'campaign-1'), true)
  await clickButton('Done')

  await clickButton('Create Subtasks')
  await page.waitForFunction(() => [...document.querySelectorAll('h2')].some(item => item.textContent === 'Create Subtasks'))
  await page.waitForFunction(() => document.querySelector('.super-admin-campaigns')?.textContent.includes('3Unassigned leads'))
  await page.evaluate(() => {
    const modal = [...document.querySelectorAll('h2')].find(item => item.textContent === 'Create Subtasks').closest('.glass-panel')
    const inputs = modal.querySelectorAll('input[type="number"]')
    for (const [input, value] of [[inputs[0], '2'], [inputs[1], '3']]) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const select = modal.querySelector('select')
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
    setter.call(select, 'days')
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.waitForFunction(() => document.querySelector('.super-admin-campaigns')?.textContent.includes('Due 3 days after creation'))
  await clickButton('Create 2 Subtasks')
  await page.waitForFunction(() => document.querySelector('.super-admin-campaigns')?.textContent.includes('7 subtasks created'))
  const subtaskCall = await page.evaluate(() => window.campaignCalls.find(call => call.action === 'createSubtasks'))
  assert.equal(subtaskCall.campaignId, 'campaign-1')
  assert.equal(subtaskCall.subtasksCount, 2)
  assert.equal(subtaskCall.tatHours, 72)
  assert.match(subtaskCall.requestId, /^[0-9a-f-]{20,}$/i)
  await clickButton('Close')

  await page.click('button[title="Pause campaign"]')
  await page.waitForFunction(() => window.campaignCalls.some(call => call.action === 'setStatus'))
  assert.deepEqual(await page.evaluate(() => window.campaignCalls.find(call => call.action === 'setStatus')), {
    action: 'setStatus', campaignId: 'campaign-1', status: 'paused',
  })
  for (const [label, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844]]) {
    await page.setViewport({ width, height, deviceScaleFactor: 1 })
    await page.evaluate(() => window.scrollTo(0, 0))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: fileURLToPath(new URL('../scratch/team-campaigns-' + label + '.png', import.meta.url)), fullPage: true })
    await page.click('button[title="More Details"]')
    await page.waitForFunction(() => document.querySelector('.super-admin-campaigns')?.textContent.includes('Lead Alpha'))
    const campaignDetails = await page.evaluate(() => [...document.querySelectorAll('h2')]
      .find(item => item.textContent === 'September Renewal').closest('.glass-panel').textContent)
    assert.match(campaignDetails, /Call every renewal lead and confirm consent/)
    assert.match(campaignDetails, /TSK-4242/)
    assert.match(campaignDetails, /Test employee \(SHR-1234\)[\s\S]*In progress[\s\S]*Deadline:/)
    assert.match(campaignDetails, /Lead Alpha[\s\S]*WITH EMPLOYEE[\s\S]*9876543210/)
    const leadTableSize = await page.$eval('[role="region"][aria-label="Uploaded leads"]', element => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }))
    assert.equal(leadTableSize.scrollWidth >= leadTableSize.clientWidth, true)
    if (width <= 390) assert.equal(leadTableSize.scrollWidth > leadTableSize.clientWidth, true)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: fileURLToPath(new URL('../scratch/team-campaign-details-' + label + '.png', import.meta.url)), fullPage: true })
    await page.evaluate(() => [...document.querySelectorAll('h2')]
      .find(item => item.textContent === 'September Renewal').closest('.glass-panel').querySelector('button.btn-icon').click())
    await page.waitForFunction(() => ![...document.querySelectorAll('h2')].some(item => item.textContent === 'September Renewal'))
  }
  assert.deepEqual(await page.evaluate(() => window.directFirestoreWrites), [])
  assert.deepEqual(await page.evaluate(() => window.directUserReads), [])
  assert.deepEqual(browserErrors, [])
  console.log('PASS: team campaign create payload includes client, instructions, payout, status and lifecycle dates')
  console.log('PASS: CSV preview, two-way split, interrupted same-key retry and <=200 lead callable chunks')
  console.log('PASS: subtask TAT days converts to hours; details show roster employee, lead state and task code')
  console.log('PASS: campaign status uses callable; no delete, direct Firestore writes, user reads or page overflow')
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 })
  await page.click('button[aria-label="Assignments"]')
  assert.equal(await page.$eval('.recent-assignments', element => /market-worker|other-team-worker|deleted-user-uid/.test(element.textContent)), false)
  await page.evaluate(() => window.finishEmployeeLookup())
  const marketRevoke = 'button[aria-label="Revoke Hospital Task for Sai (SHR-4049)"]'
  await page.waitForSelector(marketRevoke)
  assert.equal(await page.$$('button.revoke-assignment').then(buttons => buttons.length), 4)
  assert.equal(await page.$eval('button[aria-label="Revoke Expiry cleanup for Sai (SHR-4049)"]', element => element.disabled), true)
  assert.equal(await page.$('button[aria-label="Revoke Other team task for Gayatri Avula (SHR-9002)"]') !== null, true)
  assert.equal(await page.$eval('.recent-assignments', element => element.textContent.includes('Other leader history')), false)
  assert.equal(await page.$eval('.recent-assignments', element => element.textContent.includes('Assigned by: Other leader · ADM-2002')), true)
  assert.equal(await page.$eval('.recent-assignments', element => element.textContent.includes('Finished work')), false)
  assert.equal(await page.$eval('.recent-assignments', element => element.textContent.includes('market-worker') || element.textContent.includes('other-team-worker')), false)
  assert.deepEqual(await page.evaluate(() => window.employeeLookupCalls[0]), {
    assignmentIds: ['campaign-assignment', 'cleanup-attempt', 'dated-completed', 'dated-revoked', 'direct-attempt', 'finished-attempt', 'market-attempt', 'missing-profile', 'private-history'],
  })
  assert.equal(await page.$$eval('.recent-assignments button', buttons => buttons.some(button =>
    /market-worker|other-team-worker/.test(button.title + button.getAttribute('aria-label')))), false)
  await page.click('.assignment-toolbar button[aria-pressed]')
  await page.waitForSelector('.history-calendar')
  await page.click('.history-calendar button:last-child')
  await page.select('[aria-label="Assignment status"]', 'completed')
  await page.waitForFunction(() => document.querySelectorAll('.assignment-row').length === 3)
  assert.equal(await page.$$eval('.assignment-row .status-pill', items => items.every(item => item.textContent === 'Completed')), true)
  assert.equal(await page.$eval('.recent-assignments', element => element.textContent.includes('Other leader history') && element.textContent.includes('Test employee (SHR-1234)')), true)
  assert.equal(await page.$('.revoke-assignment'), null)
  await page.click('.assignment-toolbar button[aria-pressed]')
  await page.select('[aria-label="Assignment status"]', 'all')
  await page.type('[aria-label="Search assignments"]', 'SHR-9002')
  await page.waitForFunction(() => document.querySelectorAll('.assignment-row').length === 1)
  assert.match(await page.$eval('.assignment-row', row => row.textContent), /Gayatri Avula/)
  await page.type('[aria-label="Search assignments"]', '-missing')
  await page.waitForSelector('.assignment-empty', { visible: true })
  await page.click('[aria-label="Search assignments"]', { clickCount: 3 })
  await page.keyboard.press('Backspace')
  await page.waitForFunction(() => document.querySelectorAll('.assignment-row').length === 4)
  for (const [label, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844]]) {
    await page.setViewport({ width, height, deviceScaleFactor: 1 })
    await page.click('button[aria-label="Assignments"]')
    await page.evaluate(() => window.scrollTo(0, 0))
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: fileURLToPath(new URL('../scratch/team-desk-assignments-' + label + '.png', import.meta.url)), fullPage: true })
    await page.click('.assignment-toolbar button[aria-pressed]')
    await page.waitForSelector('.history-calendar')
    assert.equal(await page.$eval('.calendar-grid', element => element.scrollWidth <= element.clientWidth), true)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: fileURLToPath(new URL('../scratch/team-desk-history-' + label + '.png', import.meta.url)), fullPage: true })
    await page.click('button[aria-label="Employees & Dispatch"]')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.click('button[aria-label="Actions for Shared employee"]')
    await page.waitForSelector('#employee-actions-shared-worker:popover-open')
    assert.notEqual(await page.$('#employee-actions-shared-worker button[title="Reset password"]'), null)
    await page.click('#employee-actions-shared-worker button')
    await page.waitForSelector('dialog[open]')
    assert.equal(await page.$eval('.employee-id-card__number strong', element => element.textContent), 'SHR-5555')
    assert.equal(await page.$('dialog .employee-id-card__admin'), null)
    await page.waitForFunction(() => document.querySelector('.employee-id-card__brand img').naturalWidth > 0)
    assert.equal(await page.$eval('dialog', element => element.textContent.includes('Other leader') && element.textContent.includes('ADM-2002')), true)
    assert.equal(await page.$eval('dialog', element => element.scrollWidth <= element.clientWidth), true)
    assert.equal(await page.$eval('dialog', element => {
      const bounds = element.getBoundingClientRect();
      return Math.abs(bounds.left + bounds.width / 2 - innerWidth / 2) <= 1 && Math.abs(bounds.top + bounds.height / 2 - innerHeight / 2) <= 1;
    }), true, `ID card must be centered on ${label}`)
    await page.screenshot({ path: fileURLToPath(new URL('../scratch/employee-details-' + label + '.png', import.meta.url)) })
    await page.keyboard.press('Escape')
    await page.waitForSelector('dialog', { hidden: true })
    await page.evaluate(() => window.scrollTo(0, 0))
    assert.equal(await page.$eval('.roster-table', element => element.scrollWidth <= element.clientWidth), true)
    await page.screenshot({ path: fileURLToPath(new URL('../scratch/task-revoke-' + label + '.png', import.meta.url)), fullPage: true })
  }
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 })
  await page.click('input[aria-label="Select Shared employee"]')
  await page.click('.assign-button')
  await page.waitForFunction(() => window.assignmentCalls.length === 1)
  assert.deepEqual(await page.evaluate(() => window.assignmentCalls[0]), { employeeUids: ['shared-worker'], taskId: 'ready-task' })
  await page.waitForFunction(() => [...document.querySelectorAll('.recent-assignments > div')].some(row => row.textContent.includes('Ready task') && row.textContent.includes('Shared employee (SHR-5555)') && row.querySelector('.status-pill')?.textContent === 'Assigned'))
  assert.match(await page.$eval('.recent-assignments > div', row => row.textContent), /Ready task/)
  await page.evaluate(() => window.advanceAssignment('in_progress'))
  await page.waitForFunction(() => [...document.querySelectorAll('.recent-assignments > div')].some(row => row.textContent.includes('Ready task') && row.querySelector('.status-pill')?.textContent === 'In progress'))
  await page.evaluate(() => window.advanceAssignment('completed'))
  await page.waitForFunction(() => ![...document.querySelectorAll('.assignment-row')].some(row => row.textContent.includes('Ready task')))
  await page.click('.assignment-toolbar button[aria-pressed]')
  await page.waitForFunction(() => [...document.querySelectorAll('.recent-assignments > div')].some(row => row.textContent.includes('Ready task') && row.querySelector('.status-pill')?.textContent === 'Completed' && !row.querySelector('.revoke-assignment')))
  await page.click('.calendar-grid button[aria-label$=", 1 assignments"]')
  assert.equal(await page.$$eval('.assignment-row', rows => rows.length), 1)
  await page.click('.calendar-grid button[aria-label$=", 0 assignments"]')
  await page.waitForSelector('.assignment-empty', { visible: true })
  await page.$eval('[aria-label="History month"]', element => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(element, '2024-02')
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.waitForFunction(() => document.querySelectorAll('.calendar-grid button').length === 29)
  await page.waitForSelector('.assignment-empty', { visible: true })
  await page.$eval('[aria-label="History month"]', element => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(element, '2023-06')
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.select('[aria-label="Assignment status"]', 'completed')
  await page.waitForFunction(() => document.querySelectorAll('.assignment-row').length === 1)
  assert.equal(await page.$eval('.assignment-timeline', menu => menu.matches(':popover-open')), false)
  assert.doesNotMatch(await page.$eval('.assignment-row', row => row.innerText), /Assigned:|Accepted:|Last updated:/)
  assert.ok(await page.$eval('.assignment-row', row => row.getBoundingClientRect().height < 120))
  for (const [label, width, height] of [['desktop', 1440, 1000], ['mobile', 390, 844]]) {
    await page.setViewport({ width, height, deviceScaleFactor: 1 })
    await page.focus('.assignment-state button[title="Assignment dates"]')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.assignment-timeline:popover-open', { visible: true })
    await page.waitForFunction(() => {
      const bounds = document.querySelector('.assignment-timeline:popover-open').getBoundingClientRect()
      return bounds.left >= 0 && bounds.top >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight
    })
    assert.match(await page.$eval('.assignment-timeline:popover-open', menu => menu.innerText), /Assigned:.*\nAccepted:/)
    await page.screenshot({ path: fileURLToPath(new URL('../scratch/assignment-dates-' + label + '.png', import.meta.url)), fullPage: true })
    await page.keyboard.press('Escape')
    await page.waitForSelector('.assignment-timeline:popover-open', { hidden: true })
    await page.click('.assignment-state button[title="Assignment dates"]')
    await page.waitForSelector('.assignment-timeline:popover-open', { visible: true })
    await page.mouse.click(5, 5)
    await page.waitForSelector('.assignment-timeline:popover-open', { hidden: true })
  }
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 })
  console.log('PASS: assignment dates hidden in compact rows; keyboard opening, Escape/outside dismissal and desktop/mobile popup bounds')
  const completedRows = await page.$$eval('.assignment-row .assignment-state small', nodes => nodes.map(node => node.textContent))
  const completedByLabel = Object.fromEntries(completedRows.map(text => { const at = text.indexOf(': '); return [text.slice(0, at), text.slice(at + 2)] }))
  assert.notEqual(completedByLabel['Assigned'], 'Not recorded')
  assert.notEqual(completedByLabel['Completed'], 'Not recorded')
  assert.notEqual(completedByLabel['Assigned'], completedByLabel['Completed'])
  assert.notEqual(completedByLabel['Completed'], completedByLabel['Last updated'])
  await page.select('[aria-label="Assignment status"]', 'revoked')
  await page.waitForFunction(() => document.querySelectorAll('.assignment-row').length === 1)
  const revokedRows = await page.$$eval('.assignment-row .assignment-state small', nodes => nodes.map(node => node.textContent))
  const revokedByLabel = Object.fromEntries(revokedRows.map(text => { const at = text.indexOf(': '); return [text.slice(0, at), text.slice(at + 2)] }))
  assert.notEqual(revokedByLabel['Accepted'], 'Not recorded')
  assert.notEqual(revokedByLabel['Revoked'], 'Not recorded')
  assert.notEqual(revokedByLabel['Assigned'], revokedByLabel['Revoked'])
  assert.notEqual(revokedByLabel['Revoked'], revokedByLabel['Last updated'])
  console.log('PASS: history timeline shows distinct original Assigned/Accepted vs later Completed/Revoked/Last updated dates, including a serialized {seconds} timestamp')
  await page.click('button[aria-label="Assignments"]')
  console.log('PASS: newly assigned task shows employee and Assigned status, live In progress and Completed updates without refresh')
  assert.equal(await page.$eval('button[aria-label="Assignments"]', button => button.getAttribute('aria-pressed')), 'true')
  console.log('PASS: dispatch-first default, current-only assignments, history calendar, undated records, day filtering and leap-year month navigation')
  assert.deepEqual(browserErrors, [])
  console.log('PASS: view navigation, status filter, employee-ID search, empty results and mobile roster without horizontal scrolling')
  console.log('PASS: shared roster, cross-team assignment, creator details, ADM attribution, shared history and all-employee reset menu')
  await page.evaluate(() => { window.confirm = () => false })
  await page.click(marketRevoke)
  assert.equal(await page.evaluate(() => window.revokeCalls.length), 0)
  await page.evaluate(() => { window.confirm = () => true })
  await page.click(marketRevoke)
  await page.waitForFunction(() => window.revokeCalls.length === 1)
  assert.equal(await page.$eval(marketRevoke, element => element.disabled), true)
  await page.evaluate(() => window.failRevoke())
  await page.waitForFunction(() => document.getElementById('error').textContent === 'Test revoke failed')
  await page.waitForFunction(selector => !document.querySelector(selector)?.disabled, {}, marketRevoke)
  assert.equal(await page.$eval(marketRevoke, element => element.disabled), false)
  await page.click(marketRevoke)
  await page.waitForFunction(() => window.revokeCalls.length === 2)
  assert.deepEqual(await page.evaluate(() => window.revokeCalls[1]), {
    taskId: 'hospital-task', employeeUid: 'market-worker', assignmentId: 'market-attempt',
  })
  await page.evaluate(() => {
    window.failEmployeeLookup = true
    window.finishRevoke()
  })
  await page.waitForSelector(marketRevoke, { hidden: true })
  await page.waitForFunction(() => document.getElementById('error').textContent === 'Employee names and IDs could not be loaded. Refresh to retry.')
  assert.equal(await page.$('button[aria-label="Revoke Other team task for SHR-9002"]') !== null, true)
  assert.equal(await page.$eval('.recent-assignments', element => /market-worker|other-team-worker|deleted-user-uid/.test(element.textContent)), false)
  console.log('PASS: name with employee ID, restricted lookup, missing profiles, pending/error states, no Firebase UID labels')
  console.log('PASS: marketplace and cross-team revoke, cleanup disabled, history preserved, cancel/failure/success states, responsive layout')
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 })
  await page.click('button[aria-label="Employees & Dispatch"]')
  const input = '[role="dialog"] input'
  const submit = '[role="dialog"] .primary-button'
  const close = '[role="dialog"] button[title="Close"]'
  await page.click('button[aria-label="Actions for Test employee"]')
  await page.waitForSelector('#employee-actions-worker-test:popover-open button[title="Reset password"]')
  await page.click('#employee-actions-worker-test button[title="Reset password"]')
  await page.waitForSelector(input)
  assert.equal(await page.$eval(input, element => element.value), '')
  assert.equal(await page.evaluate(() => window.resetCalls.length), 0)
  await page.type(input, 'FixturePassword7!')
  await page.click(submit)
  await page.waitForFunction(() => window.resetCalls.length === 1)
  assert.equal(await page.$eval(input, element => element.readOnly), true)
  assert.equal(await page.$eval(close, element => element.disabled), true)
  await page.evaluate(() => window.failReset())
  await page.waitForFunction(() => document.getElementById('error').textContent === 'Test save failed')
  assert.equal(await page.$eval('#reset-modal-title', element => element.textContent), 'Reset password')
  assert.equal(await page.$eval(input, element => element.value), 'FixturePassword7!')
  await page.click(submit)
  await page.waitForFunction(() => window.resetCalls.length === 2)
  await page.evaluate(() => window.finishReset())
  await page.waitForFunction(() => document.getElementById('reset-modal-title').textContent === 'Password updated')
  assert.equal(await page.$eval(input, element => element.value), 'FixturePassword7!')
  assert.equal(await page.$eval(input, element => element.readOnly), true)
  assert.equal(await page.$(submit), null)
  assert.deepEqual(await page.evaluate(() => window.resetCalls[1]), {
    uid: 'worker-test', newPassword: 'FixturePassword7!',
  })
  await page.click(close)
  await page.waitForSelector(input, { hidden: true })
  await page.click('button[aria-label="Actions for Test employee"]')
  await page.click('#employee-actions-worker-test button[title="Reset password"]')
  await page.waitForSelector(input)
  assert.equal(await page.$eval(input, element => element.value), '')
  assert.equal(await page.evaluate(() => window.resetCalls.length), 2)
  await page.click(close)
  await page.evaluate(() => { window.failRoster = true })
  await page.click('button[aria-label="Refresh employees"]')
  await page.waitForFunction(() => document.querySelector('.empty-state')?.textContent.includes('Employees unavailable'))
  assert.equal(await page.$eval('.empty-state', element => element.textContent.includes('Roster unavailable')), true)
  await page.evaluate(() => { window.failRoster = false })
  await page.click('button[aria-label="Refresh employees"]')
  await page.waitForSelector('button[aria-label="Actions for Shared employee"]')
  await page.click('button[aria-label="Actions for Shared employee"]')
  await page.click('#employee-actions-shared-worker button[title="Reset password"]')
  await page.waitForSelector(input)
  await page.type(input, 'SharedPassword9!')
  await page.click(submit)
  await page.waitForFunction(() => window.resetCalls.length === 3)
  await page.evaluate(() => window.finishReset())
  await page.waitForFunction(() => document.getElementById('reset-modal-title').textContent === 'Password updated')
  assert.deepEqual(await page.evaluate(() => window.resetCalls[2]), {
    uid: 'shared-worker', newPassword: 'SharedPassword9!',
  })
  await page.click(close)
  await page.waitForSelector(input, { hidden: true })
  console.log('PASS: blank on open, no automatic reset, pending locked, failed save retained, saved password confirmed, reopen blank and shared employee reset')
} finally {
  await browser.close()
}