import { createRequire } from 'node:module';
const require = createRequire('E:/Project/ORCA/workspace/shiguang/geoduck/package.json');
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const results = [];

async function auditViewport(width, height, label) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, isMobile: width <= 390, hasTouch: width <= 390 });
  await page.goto('http://127.0.0.1:3300', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea', { timeout: 30000 });
  await wait(2500);

  const hoverSidebar = async () => {
    if (width > 768) { try { await page.hover('aside'); await wait(900); } catch {} }
  };
  const clickNav = async (name) => {
    if (width <= 768) {
      await page.evaluate(() => {
        const burger = Array.from(document.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === '打开导航菜单');
        if (burger && burger.offsetParent !== null) burger.click();
      });
      await wait(700);
      await page.evaluate((n) => {
        const drawer = document.querySelector('[aria-label="移动端导航"]');
        const items = drawer ? Array.from(drawer.querySelectorAll('button')) : [];
        const target = items.find(b => (b.textContent || '').trim().replace(/\d+$/, '') === n);
        if (target) target.click();
      }, name);
    } else {
      await hoverSidebar();
      await page.evaluate((n) => {
        const el = Array.from(document.querySelectorAll('[aria-label="' + n + '"]')).find(x => x.offsetParent !== null);
        if (el) (el.closest('button') ?? el).click();
      }, name);
    }
    await wait(1400);
  };
  const audit = () => page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    return {
      overflowX: doc.scrollWidth > doc.clientWidth ? `${doc.scrollWidth}>${doc.clientWidth}` : 'none',
      pageScroll: body.scrollHeight > window.innerHeight + 2 ? `body ${body.scrollHeight}>${window.innerHeight}` : 'none (shell h-screen)',
    };
  });

  results.push({ vp: label, page: '首页', ...await audit() });
  for (const name of ['待办', '日程', '账单', '联系人', '检索', '设置']) {
    await clickNav(name);
    results.push({ vp: label, page: name, ...await audit() });
  }
  // 日历视图（日程内 tab）
  await clickNav('日程');
  await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]')).filter(t => t.offsetParent !== null);
    const calTab = tabs.find(t => (t.textContent || '').trim() === '日历');
    if (calTab) calTab.click();
  });
  await wait(1100);
  results.push({ vp: label, page: '日程·日历', ...await audit() });
  // 联系人列表视图
  await clickNav('联系人');
  await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]')).filter(t => t.offsetParent !== null);
    const listTab = tabs.find(t => (t.textContent || '').trim() === '列表');
    if (listTab) listTab.click();
  });
  await wait(900);
  const contactList = await page.evaluate(() => ({
    list: Boolean(document.querySelector('[data-contact-list]')),
    rows: document.querySelectorAll('[data-contact-list] [data-object-row]').length,
    firstRow: document.querySelector('[data-contact-list] [data-object-row]')?.innerText.replace(/\s+/g, ' ').slice(0, 80) ?? '',

  }));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth ? 'OVERFLOW' : 'none');
  results.push({ vp: label, page: '联系人·列表', ...contactList, overflowX: overflow });
  await page.close();
}

await auditViewport(390, 844, '390x844');
await auditViewport(1440, 900, '1440x900');
console.log(JSON.stringify(results, null, 1));
await browser.close();
