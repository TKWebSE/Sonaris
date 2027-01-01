import { createServer } from './serve.js';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

export async function ensurePlayer(port = 5173) {
  const url = 'http://127.0.0.1:' + port + '/';
  const server = createServer();
  const started = await new Promise((resolve, reject) => {
    server.once('error', err => err.code === 'EADDRINUSE' ? resolve(false) : reject(err));
    server.listen(port, '127.0.0.1', () => resolve(true));
  });
  try {
    for (const path of ['', 'src/main.js']) {
      const response = await fetch(url + path, { redirect: 'error', signal: AbortSignal.timeout(3000) });
      if (response.status !== 200 || response.headers.get('X-Local-App') !== 'tkwebse-1471777477')
        throw new Error('別のサービスまたは旧版がポートを使用中です。保存先を変えずに起動を中止します。');
      await response.body.cancel();
    }
    return { url, server: started ? server : null };
  } catch (error) {
    if (started) server.close();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await ensurePlayer();
  console.log(url);
  if (process.platform === 'win32') spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).unref();
}
