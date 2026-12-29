import { replaceExactOnce, replaceSection } from './transform.mjs';

const streamUploadNodeUrlAndFramingSafetyLite = [
  '    const maxMb = Number(window.SummonHub?.state?.maxUploadMb) || Math.round(attachmentMaxBytes / (1024 * 1024));',
  '    if (item.file.size > maxMb * 1024 * 1024) throw new Error(t("web.lite.upload_limit", { mb: maxMb }));',
  "    const mimeType = item.file.type || 'application/octet-stream';",
  '    const useStream = item.file.size > attachmentStreamThreshold || /^(?:video|audio)\\//i.test(mimeType);',
  '    let attachment;',
  '    if (useStream) {',
  "      const baseUrl = window.SummonHub.apiPath('/api/attachments', nodeId);",
  "      const sep = baseUrl.includes('?') ? '&' : '?';",
  "      const targetUrl = `${baseUrl}${sep}name=${encodeURIComponent(item.name || 'attachment')}`;",
  "      const streamContentType = /^application\\/json\\b/i.test(mimeType) ? 'application/octet-stream' : mimeType;",
  '      const response = await fetch(targetUrl, {',
  "        method: 'POST',",
  '        headers: {',
  "          'X-Summon-Protocol': String(protocolVersion),",
  "          'X-Summon-Client-Id': item.key,",
  "          'Content-Type': streamContentType,",
  "          'X-Attachment-Name': encodeURIComponent(item.name || 'attachment'),",
  '        },',
  '        body: item.file,',
  '      });',
  '      const data = await response.json().catch(() => ({}));',
  "      if (response.status === 401 || (response.status === 409 && data?.code === 'session_changed')) {",
  '        void window.SummonHub?.handleUnauthorized?.();',
  "        throw new Error(t('web.client.relogin_account'));",
  '      }',
  '      if (response.status === 413) throw new Error(t("web.lite.upload_limit", { mb: maxMb }));',
  '      if (!response.ok) throw new Error([t("web.attachments.upload_failed_status", { status: response.status }), data?.error?.message || (typeof data?.error === "string" ? data.error : "")].filter(Boolean).join(" · "));',
].join('\n');

// Enforce Hub maxUploadMb (20 MiB) & raw binary stream upload in app/attachments.js.
export function limitUploads(code, label) {
  let out = code;
  out = replaceSection(out, label, 'dynamic-hub-max-upload-size-check',
    '    if (file.size > attachmentMaxBytes) {', '\n',
    `    const maxMb = Number(window.SummonHub?.state?.maxUploadMb) || attachmentMaxBytes / 1048576;
    if (file.size > maxMb * 1048576) {
      toast(t('web.lite.upload_named', { name: file.name, mb: maxMb }), true);
      continue;
    }`);
  return replaceSection(out, label, 'stream-upload-node-url-and-framing-safety',
    '    const mimeType = item.file.type', '      attachment = data;',
    streamUploadNodeUrlAndFramingSafetyLite + '\n');
}

export function updateDropLimit(code, label) {
  return replaceExactOnce(code, label, 'drop-max-bytes-copy',
    "t('web.attachments.size_exceeded_100mb', { name: meta?.name",
    "t('web.lite.upload_named', { mb: attachmentMaxBytes / 1048576, name: meta?.name");
}

export function openAttachment(code, label) {
  return replaceSection(code, label, 'in-app-attachment-preview',
    '    if (window.SummonDesktop?.openAttachment && url) {', "  },\n  'add-file'",
    `    if (window.SummonLitePreview?.openAttachment) {
      return window.SummonLitePreview.openAttachment({ url, view, fileId, name, openReference });
    }
    if (fileId) return openReference({ kind: 'file', id: fileId });
`);
}

const workspaceFileInAppPreviewAndDirectDownloadLite = [
  "    const imageExts = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.apng']);",
  "    const videoExts = new Set(['.mp4', '.webm', '.mov', '.m4v']);",
  "    const audioExts = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac']);",
  "    const textExts = new Set(['.txt', '.md', '.markdown', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.css', '.html', '.htm', '.svg', '.xml', '.yml', '.yaml', '.csv', '.py', '.sh', '.ps1', '.swift', '.kt', '.java', '.go', '.rs', '.c', '.h', '.cpp', '.sql', '.log', '.toml', '.ini', '.env']);",
  "    let previewHtml = '';",
  '    if (imageExts.has(ext)) {',
  '      previewHtml = `<div class="ws-preview-box"><img class="ws-preview-image" src="${esc(previewUrl)}" alt="${esc(fileName)}"></div>`;',
  '    } else if (videoExts.has(ext)) {',
  '      previewHtml = `<div class="lite-preview-media"><video controls preload="metadata" src="${esc(downloadUrl)}"></video></div>`;',
  '    } else if (audioExts.has(ext)) {',
  '      previewHtml = `<div class="lite-preview-media"><audio controls preload="metadata" src="${esc(downloadUrl)}"></audio></div>`;',
  '    } else if (textExts.has(ext) && contentLength <= 262144) {',
  '      try {',
  '        const res = await fetch(previewUrl);',
  '        if (res.ok) previewHtml = `<pre class="execution-output ws-preview-text">${esc(await res.text())}</pre>`;',
  '      } catch {}',
  '    }',
  "    return openModal(t('web.lite.remote_file'), ws?.name || ref.workspace_id,",
  '      `<p><strong>${esc(fileName)}</strong></p><p><small>${esc(ref.path)}</small></p>` +',
  '      previewHtml +',
  '      `<div class="lite-preview-actions">',
  '         <a class="primary-button" href="${esc(downloadUrl)}" download="${esc(fileName)}">${esc(t("web.hub.download_to_this_computer"))}</a>',
  '       </div>`);',
].join('\n');

// Workspace live-file preview & direct same-origin /nodes/... <a download> in app/references.js.
export function previewReference(code, label) {
  return replaceSection(code, label, 'workspace-file-in-app-preview-and-direct-download',
    '    const imageExts = new Set(', "\n  }\n  if (ref.kind === 'file')", workspaceFileInAppPreviewAndDirectDownloadLite);
}
