// Pre-compress built JS/CSS/SVG/JSON with Brotli so the server can send them without compressing on every request.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const dir = path.resolve(process.cwd(), 'dist', 'assets');
if (!fs.existsSync(dir)) process.exit(0);
let n = 0;
for (const f of fs.readdirSync(dir)) {
  if (!/\.(js|css|svg|json)$/.test(f)) continue;
  const src = path.join(dir, f);
  const buf = fs.readFileSync(src);
  if (buf.length < 1024) continue;
  fs.writeFileSync(
    src + '.br',
    zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } })
  );
  n++;
}
console.log(`precompress: ${n} files -> .br`);
