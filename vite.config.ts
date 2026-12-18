import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const rawSiteUrl = (env.VITE_SITE_URL || process.env.VITE_SITE_URL || '').trim();
  const siteUrl = /^https?:\/\//i.test(rawSiteUrl) ? rawSiteUrl.replace(/\/+$/, '') : '';
  const gscVerification = (env.VITE_GSC_VERIFICATION || process.env.VITE_GSC_VERIFICATION || '')
    .trim()
    .replace(/"/g, '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Dev-only verified project archive downloader (excluded from production builds)
      {
        name: 'dev-verified-zip-download',
        apply: 'serve',
        configureServer(server) {
          const zipPath = path.resolve(import.meta.dirname, 'taba-final-project.zip');

          const getZipMeta = () => {
            if (!fs.existsSync(zipPath)) return null;
            const stat = fs.statSync(zipPath);
            const sha256 = crypto
              .createHash('sha256')
              .update(fs.readFileSync(zipPath))
              .digest('hex');
            return {size: stat.size, sha256, filename: 'taba-final-project.zip'};
          };

          server.middlewares.use((req, res, next) => {
            const urlPath = (req.url || '').split('?')[0];

            if (urlPath === '/__dev_zip_meta') {
              const meta = getZipMeta();
              if (!meta) {
                res.statusCode = 404;
                res.end(JSON.stringify({error: 'Archive not found'}));
                return;
              }
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify(meta));
              return;
            }

            if (urlPath === '/__dev_zip_chunk') {
              if (!fs.existsSync(zipPath)) {
                res.statusCode = 404;
                res.end('Not found');
                return;
              }
              const parsed = new URL(req.url || '/', 'http://localhost');
              const start = Math.max(0, Number(parsed.searchParams.get('start') || '0'));
              const length = Math.min(
                1024 * 1024,
                Math.max(1, Number(parsed.searchParams.get('length') || '524288'))
              );
              const stat = fs.statSync(zipPath);
              if (start >= stat.size) {
                res.statusCode = 416;
                res.end('Range out of bounds');
                return;
              }
              const end = Math.min(stat.size - 1, start + length - 1);
              const chunkSize = end - start + 1;
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/octet-stream');
              res.setHeader('Content-Length', String(chunkSize));
              res.setHeader('Cache-Control', 'no-store, no-transform');
              res.setHeader('X-Content-Type-Options', 'nosniff');
              fs.createReadStream(zipPath, {start, end}).pipe(res);
              return;
            }

            if (urlPath === '/taba-final-project.zip') {
              if (!fs.existsSync(zipPath)) {
                res.statusCode = 404;
                res.end('Archive not found');
                return;
              }
              const stat = fs.statSync(zipPath);
              const range = req.headers.range;
              res.setHeader('Content-Type', 'application/zip');
              res.setHeader(
                'Content-Disposition',
                'attachment; filename="taba-final-project.zip"'
              );
              res.setHeader('Accept-Ranges', 'bytes');
              res.setHeader('Cache-Control', 'no-store, no-transform');
              res.setHeader('X-Content-Type-Options', 'nosniff');

              if (range) {
                const match = /bytes=(\d+)-(\d*)/.exec(range);
                if (match) {
                  const start = Number(match[1]);
                  const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
                  if (start > end || start >= stat.size) {
                    res.statusCode = 416;
                    res.setHeader('Content-Range', `bytes */${stat.size}`);
                    res.end();
                    return;
                  }
                  res.statusCode = 206;
                  res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
                  res.setHeader('Content-Length', String(end - start + 1));
                  fs.createReadStream(zipPath, {start, end}).pipe(res);
                  return;
                }
              }

              res.statusCode = 200;
              res.setHeader('Content-Length', String(stat.size));
              fs.createReadStream(zipPath).pipe(res);
              return;
            }

            if (urlPath === '/download-zip') {
              const meta = getZipMeta();
              res.statusCode = 200;
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>تحميل مشروع طابا | taba-final-project.zip</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f1f5f9; color: #0f172a; margin: 0; padding: 24px; display: flex; min-height: 100vh; align-items: center; justify-content: center; box-sizing: border-box; }
    .card { background: #fff; border-radius: 20px; padding: 28px; max-width: 520px; width: 100%; box-shadow: 0 12px 32px rgba(15,23,42,0.08); border: 1px solid #e2e8f0; }
    h1 { margin: 0 0 8px; font-size: 20px; color: #0b347e; }
    p { margin: 0 0 16px; font-size: 14px; color: #475569; line-height: 1.6; }
    .meta { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px; font-size: 12px; margin-bottom: 18px; word-break: break-all; }
    .btn { width: 100%; border: 0; border-radius: 12px; padding: 14px 18px; font-size: 15px; font-weight: 700; cursor: pointer; background: #1554b9; color: #fff; }
    .btn:disabled { opacity: 0.6; cursor: wait; }
    .bar-wrap { height: 10px; background: #e2e8f0; border-radius: 99px; overflow: hidden; margin-top: 14px; display: none; }
    .bar { height: 100%; width: 0%; background: #16a34a; transition: width 0.15s; }
    .status { margin-top: 10px; font-size: 13px; font-weight: 600; color: #0f172a; }
    .direct { display: inline-block; margin-top: 14px; font-size: 13px; color: #1554b9; }
  </style>
</head>
<body>
  <div class="card">
    <h1>تحميل مشروع طابا (نسخة كاملة ومفحوصة)</h1>
    <p>يتم تنزيل الأرشيف مجزّأً إلى أجزاء صغيرة ثم تجميعه وفحص بصمة SHA-256 تلقائيًا في متصفحك قبل الحفظ لضمان عدم تلف الملف أو نقصانه.</p>
    <div class="meta">
      <div><strong>اسم الملف:</strong> taba-final-project.zip</div>
      <div><strong>الحجم الدقيق:</strong> ${meta ? meta.size.toLocaleString('en-US') + ' bytes' : 'غير متوفر'}</div>
      <div><strong>SHA-256:</strong> <code>${meta ? meta.sha256 : '-'}</code></div>
    </div>
    <button id="dlBtn" class="btn" ${meta ? '' : 'disabled'}>تحميل وفحص الملف الآن (taba-final-project.zip)</button>
    <div id="barWrap" class="bar-wrap"><div id="bar" class="bar"></div></div>
    <div id="status" class="status"></div>
    <a class="direct" href="/taba-final-project.zip" download="taba-final-project.zip">رابط تنزيل مباشر بديل</a>
  </div>
  <script>
    const btn = document.getElementById('dlBtn');
    const barWrap = document.getElementById('barWrap');
    const bar = document.getElementById('bar');
    const statusEl = document.getElementById('status');

    btn.addEventListener('click', async () => {
      btn.disabled = true;
      barWrap.style.display = 'block';
      statusEl.textContent = 'جاري فحص بيانات الأرشيف...';
      try {
        const metaRes = await fetch('/__dev_zip_meta', { cache: 'no-store' });
        if (!metaRes.ok) throw new Error('فشل قراءة بيانات الأرشيف');
        const meta = await metaRes.json();
        const chunkSize = 512 * 1024;
        const chunks = [];
        let offset = 0;

        while (offset < meta.size) {
          const len = Math.min(chunkSize, meta.size - offset);
          let buf = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            const res = await fetch('/__dev_zip_chunk?start=' + offset + '&length=' + len, { cache: 'no-store' });
            if (!res.ok) continue;
            const ab = await res.arrayBuffer();
            if (ab.byteLength === len) {
              buf = new Uint8Array(ab);
              break;
            }
          }
          if (!buf) throw new Error('انقطع التحميل عند البايت ' + offset);
          chunks.push(buf);
          offset += len;
          const pct = Math.round((offset / meta.size) * 100);
          bar.style.width = pct + '%';
          statusEl.textContent = 'جاري التحميل: ' + pct + '% (' + offset.toLocaleString('en-US') + ' / ' + meta.size.toLocaleString('en-US') + ')';
        }

        statusEl.textContent = 'جاري تجميع الملف والتحقق من بصمة SHA-256...';
        const full = new Uint8Array(meta.size);
        let pos = 0;
        for (const c of chunks) {
          full.set(c, pos);
          pos += c.byteLength;
        }
        if (full[0] !== 0x50 || full[1] !== 0x4b) {
          throw new Error('الملف المجمّع لا يبدأ بترويسة ZIP صحيحة');
        }
        const digest = await crypto.subtle.digest('SHA-256', full);
        const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
        if (hex !== meta.sha256) {
          throw new Error('تطابق البصمة فشل! المتوقع ' + meta.sha256 + ' والمستلم ' + hex);
        }

        const blob = new Blob([full], { type: 'application/zip' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'taba-final-project.zip';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        statusEl.textContent = 'تم التحقق 100% وحفظ taba-final-project.zip بنجاح (' + meta.size.toLocaleString('en-US') + ' بايت).';
      } catch (err) {
        statusEl.textContent = 'خطأ: ' + (err && err.message ? err.message : err);
      } finally {
        btn.disabled = false;
      }
    });
  </script>
</body>
</html>`);
              return;
            }

            next();
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        enforce: 'post',
        configResolved(resolved) {
          (this as unknown as { _outDir?: string })._outDir = resolved.build.outDir;
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const outDir = (this as unknown as { _outDir?: string })._outDir || 'dist';
          const distDir = path.resolve(import.meta.dirname, outDir);
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {
              recursive: true,
              force: true,
              filter: (src) => !path.basename(src).startsWith('hero_'),
            });
          }
          if (siteUrl && fs.existsSync(distDir)) {
            const robotsFile = path.resolve(distDir, 'robots.txt');
            const sitemapFile = path.resolve(distDir, 'sitemap.xml');
            if (fs.existsSync(robotsFile)) {
              const updatedRobots = fs
                .readFileSync(robotsFile, 'utf8')
                .replace(/https:\/\/taba-store\.com/g, siteUrl);
              fs.writeFileSync(robotsFile, updatedRobots, 'utf8');
            }
            if (fs.existsSync(sitemapFile)) {
              const updatedSitemap = fs
                .readFileSync(sitemapFile, 'utf8')
                .replace(/https:\/\/taba-store\.com/g, siteUrl);
              fs.writeFileSync(sitemapFile, updatedSitemap, 'utf8');
            }
          }
        },
      },
      {
        name: 'seo-domain-and-gsc',
        transformIndexHtml(html: string) {
          const gscTag = gscVerification
            ? `<meta name="google-site-verification" content="${gscVerification}" />`
            : '';
          let nextHtml = html.replace('<!-- GSC_VERIFICATION_META -->', gscTag);
          if (siteUrl) {
            nextHtml = nextHtml.replace(/https:\/\/taba-store\.com/g, siteUrl);
          }
          return nextHtml;
        },
      },
    ],
    build: {
      chunkSizeWarningLimit: 750,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/firebase/') || id.includes('\\firebase\\') || id.includes('@firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('/motion/') || id.includes('\\motion\\') || id.includes('framer-motion')) {
              return 'vendor-motion';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            return 'vendor-react';
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
