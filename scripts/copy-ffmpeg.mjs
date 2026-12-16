import { cp, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const from=resolve('node_modules/@ffmpeg/core/dist/umd');
const to=resolve('public/ffmpeg');
await mkdir(to,{recursive:true});
for(const file of ['ffmpeg-core.js','ffmpeg-core.wasm']) await cp(resolve(from,file),resolve(to,file));
console.log('FFmpeg core copied to public/ffmpeg');
