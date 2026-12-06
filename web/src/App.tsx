import { useEffect, useState } from 'react';

export default function App() {
  const [health, setHealth] = useState('检测中…');

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => setHealth(JSON.stringify(data)))
      .catch(() => setHealth('后端未连接'));
  }, []);

  return (
    <main className="grid min-h-screen place-items-center px-6 text-center">
      <div>
        <h1 className="text-3xl font-black tracking-tight">LifeOS 骨架</h1>
        <p className="mt-3 text-sm">
          后端健康检查：<code className="font-mono">{health}</code>
        </p>
      </div>
    </main>
  );
}
