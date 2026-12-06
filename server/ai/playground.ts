import 'dotenv/config';

const args = process.argv.slice(2);
const text = args.filter((a) => a !== '--chat').join(' ');

if (args[0] === '--chat') {
  const { loadAll } = await import('../registry');
  const { getState } = await import('../store');
  loadAll();
  getState();
  const { chat } = await import('./chat');
  const started = Date.now();
  const r = await chat(text);
  console.log(`耗时 ${Date.now() - started}ms`);
  console.log(JSON.stringify(r, null, 2));
} else {
  const { loadAll } = await import('../registry');
  loadAll();
  const { generatePlugin } = await import('./generate');
  const r = await generatePlugin(text || '做一个背单词打卡插件，每天目标50个');
  console.log(JSON.stringify(r, null, 2));
}

process.exit(0);
