// 只读页面提取器，移植自「日在狮山」华农数据读取脚本。

const queryTerm = query => {
  if (location.hostname !== query.host || location.pathname !== query.path ||
      !['https:', 'http:'].includes(location.protocol)) return 'waiting';
  const year = document.querySelector(query.prefix + 'xnm');
  const term = document.querySelector(query.prefix + 'xqm');
  const button = document.querySelector('#search_go');
  if (!year || !term || !button || button.disabled) return 'waiting';
  // The exam page binds its click handler after jqGrid initialization.
  // A button can already exist in the DOM while its click is still a no-op.
  if (query.prefix === '#cx_' && !document.getElementById('gbox_tabGrid')) {
    return 'waiting';
  }
  const yearOption = [...year.options].find(option =>
    option.value === String(query.year) && !option.disabled);
  const termOption = [...term.options].find(option =>
    option.textContent.trim() === String(query.semester) && !option.disabled);
  if (!yearOption || !termOption) return 'missing';
  for (const [field, option] of [[year, yearOption], [term, termOption]]) {
    if (field.value === option.value) continue;
    field.value = option.value;
    field.dispatchEvent(new Event('change', {bubbles: true}));
  }
  if (year.value !== yearOption.value || term.value !== termOption.value ||
      button.disabled) return 'waiting';
  const filterIds = query.scores ? ['kcbjdm_cx'] : query.prefix === '#cx_'
    ? ['cx_ksmcdmb_id', 'cx_ksrq', 'cx_kch', 'kc_cx'] : [];
  for (const id of filterIds) {
    const filter = document.getElementById(id);
    if (filter?.value) {
      filter.value = '';
      filter.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  button.click();
  return 'queried';
};

const expandPage = (host, path) => {
  if (location.hostname !== host || location.pathname !== path) return false;
  const pager = document.querySelector('#pager select');
  const pages = document.querySelector('#sp_1_pager');
  const total = document.querySelector('#pager_right')?.textContent.match(/共\s*(\d+)\s*条/);
  if (!pager || !pages || Number(pages.textContent) < 2 || !total) return false;
  const needed = Number(total[1]);
  if (needed > 5000) return false;
  const sizes = [...pager.options].map(option => Number(option.value))
    .filter(size => size >= needed && size <= 5000).sort((a, b) => a - b);
  if (!sizes.length || String(sizes[0]) === pager.value) return false;
  pager.value = String(sizes[0]);
  pager.dispatchEvent(new Event('change', {bubbles: true}));
  return true;
};

const readTimetable = q => {
 const clean=e=>(e?.textContent||'').replace(/\s+/g,' ').trim(),fail=error=>({error});
 if(!['http:','https:'].includes(location.protocol)||location.hostname!=='byjxyt.hzau.edu.cn'||location.pathname!=='/kbcx/xskbcx_cxXskbcxIndex.html')return fail('请进入官方学生课表查询');
 const y=document.querySelector('#xnm'),s=document.querySelector('#xqm');
 if(y?.value!==String(q.year)||clean(s?.selectedOptions[0])!==String(q.semester))return fail('请在官方页面查询所选学期后再读取');
 const tables=[...document.querySelectorAll('table[id^="kbgrid_table_"]')];
 if(!tables.length)return fail('课表尚未加载或本学期未开放，已保留旧课表');
 const ids=new Set(),blocks=[],other=[];
 for(const table of tables){
  const header=clean(table.querySelector('.timetable_title')),id=header.match(/学号[：:]\s*(\d{5,20})(?!\d)/),term=header.match(/(20\d\d)-(20\d\d)学年第([12])学期/);
  if(!id||!term||Number(term[1])!==q.year||Number(term[2])!==q.year+1||Number(term[3])!==q.semester)return fail('课表身份或学期未能确认，已保留旧课表');
  ids.add(id[1]);
  for(const b of table.querySelectorAll('.timetable_con')){
   const cell=b.closest('td'),day=Number(cell?.id?.split('-')[0]),fields={};
   for(const p of b.querySelectorAll('p')){const label=p.querySelector('[title]')?.getAttribute('title');if(label)fields[label]=clean(p);}
   blocks.push({name:clean(b.querySelector('.title')),day,timeline:fields['节/周']||'',room:fields['上课地点']||'',teacher:fields['教师']||'',assessment:fields['考核方式']||'',credit:fields['学分']||''});
  }
  for(const t of table.querySelectorAll('.timetable_title')){const text=clean(t);if(/^其它课程[：:]/.test(text))other.push(text.replace(/^其它课程[：:]\s*/,''));}
 }
 if(ids.size!==1)return fail('课表包含不同账号，已保留旧课表');
 return {studentId:[...ids][0],year:q.year,semester:q.semester,blocks,other};
};

const readGrid = q => {
  const fail = error => ({error});
  const get = id => document.getElementById(id);
  const text = node => String(node ? node.textContent || '' : '').trim();
  if ((location.protocol !== 'http:' && location.protocol !== 'https:') ||
      location.hostname !== q.host || location.pathname !== q.path) {
    return fail('请打开学校的查询结果页');
  }
  const prefix = q.scores ? '' : 'cx_';
  const year = get(prefix + 'xnm');
  const semester = get(prefix + 'xqm');
  if (!year || year.value !== String(q.year) || !semester || !semester.options ||
      text(semester.options[semester.selectedIndex]) !== String(q.semester)) {
    return fail('请在官方页面选择对应学年学期并点击查询');
  }
  const tables = document.getElementsByTagName('table');
  let grid;
  for (let i = 0; i < tables.length; i++) {
    if (tables[i].id === 'tabGrid' && tables[i].rows) {
      grid = tables[i];
      break;
    }
  }
  const button = get('search_go');
  if (!grid || (button && button.disabled)) {
    return fail('请等官方查询加载完成后再读取');
  }
  const scoreType = get('kcbjdm_cx');
  if (q.scores && (!scoreType || scoreType.value !== '')) {
    return fail('请将课程标记设为全部后查询');
  }
  if (!q.scores) {
    const filters = ['cx_ksmcdmb_id', 'cx_ksrq', 'cx_kch', 'kc_cx'];
    for (let i = 0; i < filters.length; i++) {
      const control = get(filters[i]);
      if (control && String(control.value || '').trim()) {
        return fail('请清除考试名称、日期、课程和地点的附加筛选后查询');
      }
    }
  }
  const nodes = [];
  for (let i = 0; i < grid.rows.length; i++) {
    if (/(^|\s)jqgrow(\s|$)/.test(grid.rows[i].className || '')) {
      nodes.push(grid.rows[i]);
    }
  }
  if (!nodes.length) {
    return fail(/没有符合条件记录/.test(text(grid))
      ? '官方页面显示未查到记录，已保留上次缓存'
      : '请先在官方页面点击查询');
  }
  const pages = text(get('sp_1_pager'));
  const total = /共\s*(\d+)\s*条/.exec(text(get('pager_right')));
  if (pages !== '1' || !total || Number(total[1]) !== nodes.length || nodes.length > 5000) {
    return fail('结果有多页或仍在加载，请调大网页每页条数，待全部记录显示后再读取');
  }
  const keys = q.scores
    ? ['xh', 'xnmmc', 'xqmmc', 'kcmc', 'cj', 'xf', 'jd', 'kcxzmc', 'cjsfzf']
    : ['xh', 'xnmc', 'xqmmc', 'kcmc', 'ksmc', 'kssj', 'cdmc', 'zwh'];
  const rows = [];
  for (let i = 0; i < nodes.length; i++) {
    const row = {};
    const cells = nodes[i].cells;
    for (let j = 0; j < keys.length; j++) {
      const key = keys[j];
      row[key] = '';
      for (let k = 0; k < cells.length; k++) {
        if (cells[k].getAttribute('aria-describedby') === 'tabGrid_' + key) {
          row[key] = text(cells[k]);
          break;
        }
      }
    }
    rows.push(row);
  }
  return {
    studentId: rows[0].xh,
    year: q.year,
    semester: q.semester,
    complete: true,
    rows,
  };
};

const readSports = () => new Promise(resolve => {
  const fail = message => resolve({error: message});
  if (location.protocol !== 'https:' || location.hostname !== 'tygl.hzau.edu.cn' || location.pathname !== '/main.php' ||
      new URLSearchParams(location.search).get('title') !== 'stu_pe_score') {
    fail('请先登录健康云，进入体育课 → 体育成绩页面'); return;
  }
  const clean = e => (e?.textContent || '').replace(/\s+/g, ' ').trim();
  const table = [...document.querySelectorAll('table')].find(t => {
    const h = [...(t.rows[0]?.cells || [])].map(clean);
    return h.length === 10 && h[0] === '学年' && h[2] === '体育课程' && h[9] === '详情';
  });
  if (!table) { fail('没有识别到体育成绩表，请进入体育课 → 体育成绩页面'); return; }
  const rows = [...table.rows].filter(r => r.closest('table') === table && r.cells.length === 10 && /^20\d{2}-20\d{2}$/.test(clean(r.cells[0])));
  if (!rows.length || rows.length > 80) { fail('平台没有返回可读取的体育课程，请核对成绩页面'); return; }
  const links = rows.map(r => r.cells[9].querySelector('a'));
  const parts = links.map(a => a?.id?.split('@@'));
  if (parts.some(p => !p || p.length !== 4 || !/^\d+$/.test(p[3])) || new Set(parts.map(p => p[3])).size !== 1) {
    fail('未能核对健康云账号，请刷新成绩页面后重试'); return;
  }
  if (links.some(a => !/^javascript:getresult\(/.test(a.getAttribute('href') || ''))) {
    fail('成绩展开方式已变化，请打开官方页面核对'); return;
  }
  const courses = [];
  const deadline = Date.now() + 57000;
  const detailHeaders = '项目名称|成绩|得分|补考成绩|补考得分|折合分|成绩录入时间';

  function readCourse(index) {
    if (index === links.length) {
      resolve({studentId: parts[0][3], courses});
      return;
    }
    const link = links[index];
    if (clean(link).includes('展开')) link.click();
    waitForCourse(index, 0);
  }

  function waitForCourse(index, round) {
    const link = links[index];
    const detail = document.getElementById(link.id + '@@td')?.querySelector('table');
    const columns = [...(detail?.rows[0]?.cells || [])].map(clean).join('|');
    const rowsWithValues = [...(detail?.rows || [])].slice(1)
      .filter(row => row.cells.length === 7 && clean(row.cells[0]));
    if (columns !== detailHeaders || !rowsWithValues.length) {
      if (round >= 60 || Date.now() >= deadline) {
        fail('第 ' + (index + 1) + ' 门体育课明细加载未完成，已保留原成绩。可重试同步。');
        return;
      }
      setTimeout(() => waitForCourse(index, round + 1), 350);
      return;
    }
    const items = rowsWithValues.map(row => {
      const d = [...row.cells].map(clean);
      return {name:d[0], result:d[1], score:d[2], makeupResult:d[3], makeupScore:d[4], converted:d[5], recordedAt:d[6]};
    });
    const c = [...rows[index].cells].map(clean);
    courses.push({year:c[0], semester:Number(c[1]), course:c[2], actualScore:c[3], actualGrade:c[4], termScore:c[5], termGrade:c[6], special:c[7], teacher:c[8], items});
    setTimeout(() => readCourse(index + 1), 150);
  }

  readCourse(0);
});

function readRunning() {
  const text = cell => cell.textContent.replace(/\s+/g, ' ').trim();
  const tables = Array.from(document.querySelectorAll('table'));
  const profile = tables.find(table => Array.from(table.rows[0]?.cells ?? [])
    .some(cell => text(cell) === '学号'));
  const account = Array.from(profile?.rows ?? []).flatMap(row => Array.from(row.cells));
  const idIndex = account.findIndex(cell => text(cell) === '学号');
  const studentId = idIndex >= 0 && account[idIndex + 1] ? text(account[idIndex + 1]) : '';
  const table = tables.find(table =>
    Array.from(table.rows[0]?.cells ?? [], text).join('|') === '学年|学期|环湖跑(801)/次');
  const terms = Array.from(table?.rows ?? []).slice(1)
    .filter(row => row.closest('table') === table && row.cells.length === 3)
    .map(row => {
      const [year, semester, originalCount] = Array.from(row.cells, text);
      const count = originalCount.replace(/\(?\s*查看明细\s*\)?/g, '').trim();
      return { year, semester: Number(semester), count };
    })
    .filter(term => /^20\d{2}-20\d{2}$/.test(term.year) &&
      [1, 2].includes(term.semester) && /^\d+$/.test(term.count));
  if (!/^\d{5,20}$/.test(studentId) || !terms.length) {
    return { error: '未找到可核对的环湖跑学期统计' };
  }
  return { studentId, terms };
}
