import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { HttpError } from './errors.js';

const run = promisify(execFile);
const invalid = () =>
  new HttpError(422, 'Choose a readable image or unlocked PDF within the document limits.');
async function poppler(program, args, cwd) {
  try {
    return await run(
      '/usr/bin/prlimit',
      ['--as=268435456', '--cpu=7', '--fsize=10485760', '--', '/usr/bin/' + program, ...args],
      {
        cwd,
        env: { PATH: '/usr/bin:/bin', LANG: 'C' },
        timeout: 9000,
        killSignal: 'SIGKILL',
        maxBuffer: 128 * 1024,
      },
    );
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('Document reader unavailable');
    throw invalid();
  }
}

export async function identityCopy(bytes, type, maximumPages = 4) {
  if (!Buffer.isBuffer(bytes)) throw invalid();
  if (type === 'image/jpeg' || type === 'image/png') {
    const signature = type === 'image/png' ? '89504e470d0a1a0a' : 'ffd8ff';
    if (bytes.subarray(0, signature.length / 2).toString('hex') !== signature) throw invalid();
    try {
      const { default: sharp } = await import('sharp');
      const img = sharp(bytes, { limitInputPixels: 24000000, failOn: 'warning' });
      const meta = await img.metadata();
      if ('image/' + meta.format !== type) throw invalid();
      const content = await img
        .rotate()
        .resize({ width: 2200, height: 2200, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 88 })
        .toBuffer();
      return { type: 'image/jpeg', content };
    } catch {
      throw invalid();
    }
  }
  if (type !== 'application/pdf' || !bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw invalid();
  const dir = await mkdtemp(join(tmpdir(), 'hk-identity-'));
  try {
    await writeFile(join(dir, 'input.pdf'), bytes, { mode: 0o600 });
    const { stdout } = await poppler('pdfinfo', ['input.pdf'], dir);
    const pages = Number(/^Pages:\s+(\d+)/m.exec(stdout)?.[1]);
    if (!pages || pages > maximumPages || /^Encrypted:\s+yes/im.test(stdout)) throw invalid();
    await poppler(
      'pdftoppm',
      ['-jpeg', '-scale-to', '1800', '-jpegopt', 'quality=85', 'input.pdf', 'page'],
      dir,
    );
    const doc = new PDFDocument({ autoFirstPage: false }),
      chunks = [];
    const complete = new Promise((resolve, reject) => {
      doc.on('data', (buf) => chunks.push(buf));
      doc.once('end', () => resolve(Buffer.concat(chunks)));
      doc.once('error', reject);
    });
    for (let i = 1; i <= pages; i++) {
      const jpg = await readFile(join(dir, 'page-' + String(i).padStart(String(pages).length, '0') + '.jpg'));
      const { width, height } = doc.openImage(jpg);
      doc.addPage({ size: [width * 0.5, height * 0.5], margin: 0 }).image(jpg, 0, 0, { width: width * 0.5 });
    }
    doc.end();
    const content = await complete;
    if (content.length > 5242880) throw invalid();
    return { type, content };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
