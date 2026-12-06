const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const wallMessage = '学校拦截了本次访问，请过一段时间或连接校园网后再同步';
const blocked = () => (document.body?.innerText ?? '').includes('您的请求可能存在威胁，已被拦截');

async function readAcademic(step) {
  const q = {
    ...step,
    scores: step.kind === 'scores',
    prefix: step.kind === 'exams' ? '#cx_' : '#',
  };
  for (let i = 0; i < 40; i++) {
    if (blocked()) return { error: wallMessage, stop: true };
    const state = queryTerm(q);
    if (state === 'missing') return { error: '学校未开放所选学期' };
    if (state === 'queried') {
      let expanded = false;
      let result;
      await wait(1200);
      for (let poll = 0; poll < 36; poll++) {
        if (blocked()) return { error: wallMessage, stop: true };
        result = step.kind === 'timetable' ? readTimetable(q) : readGrid(q);
        if (!result.error || result.error.includes('未查到记录')) return result;
        if (step.kind !== 'timetable' && !expanded) expanded = expandPage(q.host, q.path);
        await wait(500);
      }
      return result;
    }
    await wait(500);
  }
  return { error: '学校查询页未加载完成' };
}

async function readSchoolPage(step) {
  if (blocked()) return { error: wallMessage, stop: true };
  if (step.kind === 'portal') {
    // An existing CAS session can redirect directly to this landing page.
    for (let i = 0; i < 120; i++) {
      if (blocked()) return { error: wallMessage, stop: true };
      const text = document.body?.innerText ?? '';
      if (/个人中心/.test(document.title) && /我的服务|我的课表/.test(text)) return {};
      await wait(500);
    }
    return { error: '教育教学门户未进入个人中心，请确认已登录', stop: true };
  }
  if (step.kind === 'health') {
    return /(?:^|\/)login(?:\.php|\.html)?\/?$/.test(location.pathname)
      ? { error: '健康云登录未完成', stop: true } : {};
  }
  if (step.kind === 'sports') return await readSports();
  if (step.kind === 'running') return readRunning();
  return await readAcademic(step);
}

async function syncPage() {
  const step = await chrome.runtime.sendMessage({ type: 'school-ready' });
  if (!step) return;
  const { kind } = step;
  try {
    const data = await readSchoolPage(step);
    await chrome.runtime.sendMessage({
      type: 'school-result', kind, data: data.studentId ? data : undefined,
      error: data.error, stop: data.stop,
    });
  } catch {
    await chrome.runtime.sendMessage({ type: 'school-result', kind, error: '学校页面结构变化或读取失败' });
  }
}

if (typeof globalThis.chrome?.runtime?.sendMessage === 'function') {
  void syncPage().catch(() => {});
}
