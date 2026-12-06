const channel = 'campuscopilot-hzau';
const deadline = 'hzau-sync';
const teachingPortal = 'https://jyjx.hzau.edu.cn/';
const healthPortal = 'https://cas-paas.hzau.edu.cn/cas/login?service=https%3A%2F%2Ftygl.hzau.edu.cn%2F';
const healthUrl = 'https://tygl.hzau.edu.cn/main.php?module=stu&title=';
const steps = {
  portal: { host: 'jyjx.hzau.edu.cn' },
  timetable: {
    host: 'byjxyt.hzau.edu.cn',
    path: '/kbcx/xskbcx_cxXskbcxIndex.html',
    menu: 'N2151',
  },
  exams: {
    host: 'byjxyt.hzau.edu.cn',
    path: '/kwgl/kscx_cxXsksxxIndex.html',
    menu: 'N358105',
  },
  scores: {
    host: 'jwgl.hzau.edu.cn',
    path: '/cjcx/cjcx_cxDgXscj.html',
    menu: 'N305005',
  },
  health: { host: 'tygl.hzau.edu.cn' },
  sports: { host: 'tygl.hzau.edu.cn', path: '/main.php', title: 'stu_pe_score' },
  running: { host: 'tygl.hzau.edu.cn', path: '/main.php', title: 'stu_sun_score' },
};

function pageUrl(kind) {
  const { host, path, menu, title } = steps[kind];
  if (title) return healthUrl + title;
  const target = encodeURIComponent(`${path.slice(1)}?gnmkdm=${menu}&layout=default`);
  return kind === 'scores'
    ? `https://${host}/sso/hnyyxyiotlogin?url=${target}`
    : `http://${host}/swlogin?url=${target}`;
}

// Chrome may suspend the worker while the student is signing in.
let pending = Promise.resolve();
function serialize(operation) {
  const next = pending.then(operation);
  pending = next.catch(error => console.error('华农同步', error));
  return next;
}

async function loadJob() {
  return (await chrome.storage.session.get('job')).job;
}

async function send(job, message) {
  await chrome.scripting.executeScript({
    target: { tabId: job.appTab },
    args: [channel, job.token, message],
    func: (source, token, payload) => {
      if (document.querySelector('[data-hzau-sync]')?.getAttribute('data-hzau-sync') === token) {
        window.postMessage({ source, token, ...payload }, location.origin);
      }
    },
  }).catch(() => {});
}

async function finish(job) {
  await chrome.storage.session.remove('job');
  await chrome.alarms.clear(deadline);
  await send(job, { type: 'complete', results: job.results, errors: job.errors });
}

chrome.action.onClicked.addListener(tab => {
  void serialize(async () => {
    if (!tab.id) return;
    const existing = await loadJob();
    if (existing) {
      await send(existing, { type: 'started' });
      return;
    }
    const [page] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const root = document.querySelector('[data-hzau-sync]');
        return root ? {
          token: root.getAttribute('data-hzau-sync'),
          year: Number(root.querySelector('[name=hzau-year]')?.value),
          semester: Number(root.querySelector('[name=hzau-semester]')?.value),
        } : null;
      },
    });
    const request = page.result;
    if (!request?.token || !Number.isInteger(request.year) ||
        request.year < 2000 || request.year > 2099 ||
        ![1, 2].includes(request.semester)) {
      await chrome.action.setBadgeText({ tabId: tab.id, text: '打开插件' });
      return;
    }

    const academic = await chrome.tabs.create({ active: false });
    const health = await chrome.tabs.create({ active: false });
    const job = {
      ...request, appTab: tab.id, token: request.token, results: [], errors: [],
      work: {
        [academic.id]: ['portal', 'timetable', 'exams', 'scores'],
        [health.id]: ['health', 'sports', 'running'],
      },
    };
    await chrome.storage.session.set({ job });
    await chrome.alarms.create(deadline, { delayInMinutes: 8 });
    await chrome.action.setBadgeText({ tabId: tab.id, text: '' });
    await send(job, { type: 'started' });
    await chrome.tabs.update(health.id, { url: healthPortal });
    await chrome.tabs.update(academic.id, { url: teachingPortal, active: true });
  });
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender.tab?.id || !['school-ready', 'school-result'].includes(message.type)) return;
  serialize(async () => {
    const job = await loadJob();
    const queue = job?.work[sender.tab.id];
    const kind = queue?.[0];
    if (!kind || sender.frameId !== 0 || !sender.url) return null;
    const step = steps[kind];
    const url = new URL(sender.url);
    if (url.hostname !== step.host || (step.path && url.pathname !== step.path) ||
        (step.title && url.searchParams.get('title') !== step.title)) return null;
    if (message.type === 'school-ready') return { ...step, kind, year: job.year, semester: job.semester };
    if (message.kind !== kind) return null;
    if (message.error) job.errors.push(message.error);
    else if (message.data) job.results.push({ ...message.data, kind });
    if (message.stop) queue.length = 0;
    else queue.shift();
    if (!Object.values(job.work).some(list => list.length)) await finish(job);
    else await chrome.storage.session.set({ job });
    if (queue.length) await chrome.tabs.update(sender.tab.id, { url: pageUrl(queue[0]) });
    return null;
  }).then(respond, () => respond(null));
  return true;
});

chrome.tabs.onRemoved.addListener(tabId => {
  void serialize(async () => {
    const job = await loadJob();
    if (!job?.work[tabId]?.length) return;
    delete job.work[tabId];
    job.errors.push('学校页面已关闭，未完成的查询已跳过');
    if (Object.values(job.work).some(queue => queue.length)) await chrome.storage.session.set({ job });
    else await finish(job);
  });
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name !== deadline) return;
  void serialize(async () => {
    const job = await loadJob();
    if (!job) return;
    job.errors.push('学校同步超时，请确认两个学校页面均已完成登录');
    await finish(job);
  });
});
