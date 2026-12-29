import { t as tr, translatedHtml as th } from './app/i18n.js';
import { esc, toast } from './app/dom.js';
import { attachmentSize, openImageLightbox } from './app/media.js';
import { openModal } from './app/modals.js';

window.SummonLiteNotify = toast;

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.apng']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac']);
const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.css', '.html', '.htm', '.svg', '.xml', '.yml', '.yaml', '.csv', '.tsv', '.py',
  '.sh', '.ps1', '.swift', '.kt', '.java', '.go', '.rs', '.c', '.h', '.cpp', '.sql',
  '.log', '.toml', '.ini', '.conf', '.cfg',
]);
const MAX_TEXT_PREVIEW_BYTES = 262_144;

function extOf(name = '') {
  const clean = String(name || '').split(/[?#]/)[0].trim();
  const m = clean.match(/\.[^./\\]+$/);
  return m ? m[0].toLowerCase() : '';
}

function downloadActionHtml(downloadUrl, fileName) {
  return `<div class="lite-preview-actions">
    <a class="primary-button" href="${esc(downloadUrl)}" download="${esc(fileName)}">${th('web.hub.download_to_this_computer')}</a>
  </div>`;
}

export async function openLiteAttachment({ url = '', view = '', fileId = '', name = 'file', openReference }) {
  if (fileId && typeof openReference === 'function') {
    return openReference({ kind: 'file', id: fileId });
  }
  const targetUrl = url || view;
  if (!targetUrl) return;

  const ext = extOf(name || targetUrl);
  if (IMAGE_EXTS.has(ext)) {
    openImageLightbox([{ src: targetUrl, download: targetUrl, name }], 0);
    return;
  }

  if (VIDEO_EXTS.has(ext)) {
    openModal(tr('web.hub.video_preview'), name,
      `<div class="lite-preview-media"><video controls preload="metadata" src="${esc(targetUrl)}"></video></div>` +
      downloadActionHtml(targetUrl, name));
    return;
  }

  if (AUDIO_EXTS.has(ext)) {
    openModal(tr('web.hub.audio_preview'), name,
      `<div class="lite-preview-media"><audio controls preload="metadata" src="${esc(targetUrl)}"></audio></div>` +
      downloadActionHtml(targetUrl, name));
    return;
  }

  let contentLength = 0;
  let contentType = '';
  try {
    const head = await fetch(targetUrl, { method: 'HEAD' });
    if (!head.ok) {
      toast(tr('web.hub.couldnt_read_file_http', { value: head.status }), true);
      return;
    }
    contentLength = Number(head.headers.get('content-length') || 0);
    contentType = String(head.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  } catch (error) {
    toast(error?.message || tr('web.hub.cant_reach_the_remote_computer_to'), true);
    return;
  }

  if (contentType.startsWith('image/') && contentType !== 'image/svg+xml') {
    openImageLightbox([{ src: targetUrl, download: targetUrl, name }], 0);
    return;
  }
  if (contentType.startsWith('video/')) {
    openModal(tr('web.hub.video_preview'), name,
      `<div class="lite-preview-media"><video controls preload="metadata" src="${esc(targetUrl)}"></video></div>` +
      downloadActionHtml(targetUrl, name));
    return;
  }
  if (contentType.startsWith('audio/')) {
    openModal(tr('web.hub.audio_preview'), name,
      `<div class="lite-preview-media"><audio controls preload="metadata" src="${esc(targetUrl)}"></audio></div>` +
      downloadActionHtml(targetUrl, name));
    return;
  }

  const canPreviewText = (TEXT_EXTS.has(ext) || contentType === 'text/plain' || contentType === 'application/json')
    && (!contentLength || contentLength <= MAX_TEXT_PREVIEW_BYTES);

  let previewBody = '';
  if (canPreviewText) {
    try {
      const res = await fetch(view || targetUrl);
      if (res.ok) {
        const text = await res.text();
        previewBody = `<pre class="execution-output ws-preview-text">${esc(text)}</pre>`;
      }
    } catch {}
  }

  const sizeInfo = contentLength > 0 ? attachmentSize(contentLength) : '';
  const metaLine = [sizeInfo, ext ? ext.slice(1).toUpperCase() : ''].filter(Boolean).join(' · ');
  const hintHtml = !previewBody
    ? `<p class="subtle" style="margin-top:8px">${contentLength > MAX_TEXT_PREVIEW_BYTES ? tr('web.hub.download_this_large_file_to_see') : tr('web.hub.this_format_cant_be_previewed_here')}</p>`
    : '';

  openModal(tr('web.hub.preview_and_download'), metaLine || tr('web.hub.remote_file'),
    `<p><strong>${esc(name)}</strong></p>` +
    previewBody +
    hintHtml +
    downloadActionHtml(targetUrl, name));
}

window.SummonLitePreview = Object.freeze({
  openAttachment: openLiteAttachment,
  IMAGE_EXTS,
  VIDEO_EXTS,
  AUDIO_EXTS,
  TEXT_EXTS,
  extOf,
});
