import { t } from './i18n.js';

// Display-only projections. IDs, submitted answers, model text and stored messages stay original.
function reinviteLabels(hint) {
  if (hint?.kind !== 'reinvite' || typeof hint.name !== 'string' || !hint.name.trim()) return null;
  const args = { name: hint.name };
  return {
    title: t('protect.auth.grant.reinvite_title'),
    question: t('protect.auth.grant.reinvite_question', args),
    body: t('protect.auth.grant.reinvite_body', args),
  };
}

export function reinviteSummary(item) {
  if (item?.kind !== 'confirm') return null;
  if (item.ui_hint) return reinviteLabels(item.ui_hint);
  const view = reinviteView(item.prompt);
  return view && { title: view.prompt.title, question: view.prompt.questions[0].label, body: view.body };
}

export function reinviteView(prompt) {
  const labels = reinviteLabels(prompt?.ui_hint);
  if (!labels || prompt.questions?.length !== 1 || prompt.questions[0]?.id !== 'reinvite') return null;
  const question = prompt.questions[0];
  const options = question.options;
  if (!Array.isArray(options) || options.length !== 2 || !options.some(o => o?.id === 'invite')
      || !options.some(o => o?.id === 'decline')) return null;
  return {
    body: labels.body,
    prompt: {
      ...prompt, title: labels.title,
      questions: [{
        ...question, label: labels.question,
        options: options.map(o => ({
          ...o, label: t(o.id === 'invite' ? 'protect.auth.grant.reinvite_invite' : 'protect.auth.grant.reinvite_decline'),
        })),
      }],
    },
  };
}

export function approvalQuestion(request) {
  const hint = request?.ui_hint;
  if (request?.kind !== 'approval' || typeof hint?.detail !== 'string') return null;
  const label = hint.kind === 'codex_command' ? t('protect.auth.exec.codex_command')
    : hint.kind === 'codex_files' ? t('protect.auth.exec.codex_files') : null;
  return label ? label + '\n' + hint.detail : null;
}

export function packProgress(item) {
  const hint = item?.ui_hint;
  if (hint?.kind !== 'ui_pack' || typeof hint.locale !== 'string' || !hint.locale
    || !Number.isSafeInteger(hint.done) || !Number.isSafeInteger(hint.total)
    || hint.done < 0 || hint.total < hint.done) return null;
  return t('activity.ui_pack_progress', { locale: hint.locale, done: hint.done, total: hint.total });
}
