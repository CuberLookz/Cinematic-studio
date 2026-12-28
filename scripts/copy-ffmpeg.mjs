import { cp, mkdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const from = resolve('node_modules/@ffmpeg/core/dist/umd');
const to = resolve('public/ffmpeg');
const files = ['ffmpeg-core.js', 'ffmpeg-core.wasm'];

await mkdir(to, { recursive: true });

let copied = 0;
for (const file of files) {
  const src = resolve(from, file);
  const dst = resolve(to, file);
  const srcStat = await stat(src);
  let same = false;
  try {
    const dstStat = await stat(dst);
    same = dstStat.size === srcStat.size;
  } catch {
    same = false;
  }
  if (!same) {
    await cp(src, dst);
    copied++;
  }
}

console.log(copied ? `FFmpeg core copied (${copied} file${copied === 1 ? '' : 's'}) to public/ffmpeg` : 'FFmpeg core already up to date in public/ffmpeg');
