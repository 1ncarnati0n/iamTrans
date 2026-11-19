importScripts('lib.js');

// API keys come from .env in the extension folder (preferred) or the popup (chrome.storage.local),
// and are only read here, never in the content script or the popup.
chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg.type === 'envStatus') { // tell the popup which settings .env provides, never the values
    env().then((e) => send({ deeplKey: !!e.DEEPL_API_KEY, claudeKey: !!e.ANTHROPIC_API_KEY, claudeModel: !!e.CLAUDE_MODEL }));
    return true;
  }
  if (msg.type === 'state') return badge(_sender.tab?.id, msg.state);
  if (msg.type !== 'translate') return;
  run(msg.engine, msg.texts).then((result) => send({ result }), (e) => send({ error: e.message || String(e) }));
  return true; // async response
});

const BADGE = { busy: ['…', '#f59e0b'], on: ['ON', '#111111'], err: ['!', '#dc2626'], off: [''] };
function badge(tabId, state) {
  if (!tabId) return;
  const [text, color] = BADGE[state] || BADGE.off;
  chrome.action.setBadgeText({ tabId, text });
  if (color) chrome.action.setBadgeBackgroundColor({ tabId, color });
}
// A tab-specific badge survives navigation; the new page starts untranslated.
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.status === 'loading') badge(tabId, 'off'); });

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd !== 'toggle-translate' || !tab?.id) return;
  const { engine = 'chrome', mode = 'bilingual' } = await chrome.storage.local.get(['engine', 'mode']);
  chrome.tabs.sendMessage(tab.id, { type: 'toggle', engine, mode }).catch(() => {}); // chrome:// pages etc.
});

// .env is a gitignored file next to manifest.json (unpacked install only); missing file = {}.
// Read once per service-worker lifetime; reloading the extension picks up edits.
let envP;
function env() {
  return (envP ??= fetch(chrome.runtime.getURL('.env'))
    .then(async (r) => (r.ok ? IAT.parseEnv(await r.text()) : {}))
    .catch(() => ({})));
}

// Parallel batches can hit rate limits / overload: wait (retry-after or 1s) and try once more.
async function post(url, init) {
  const r = await fetch(url, init);
  if (![429, 503, 529].includes(r.status)) return r;
  const wait = Math.min(Number(r.headers.get('retry-after')) || 1, 10);
  await new Promise((ok) => setTimeout(ok, wait * 1000));
  return fetch(url, init);
}

async function run(engine, texts) {
  const s = await chrome.storage.local.get(['deeplKey', 'claudeKey', 'claudeModel']);
  const e = await env();
  if (engine === 'deepl') return deepl(texts, e.DEEPL_API_KEY || s.deeplKey);
  if (engine === 'claude') {
    return claude(texts, e.ANTHROPIC_API_KEY || s.claudeKey, e.CLAUDE_MODEL || s.claudeModel || 'claude-opus-5-5',
      e.ANTHROPIC_WORKSPACE_ID);
  }
  throw new Error('unknown engine ' + engine);
}

async function deepl(texts, key) {
  if (!key) throw new Error('DeepL API 키가 없습니다 (.env 의 DEEPL_API_KEY 또는 팝업에서 입력)');
  const host = key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
  const r = await post(host + '/v2/translate', {
    method: 'POST',
    headers: { Authorization: 'DeepL-Auth-Key ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: texts.map(IAT.toDeeplHtml), target_lang: 'KO', tag_handling: 'html' }),
  });
  if (!r.ok) throw new Error(`DeepL ${r.status}: ${await r.text()}`);
  return (await r.json()).translations.map((t) => IAT.fromDeeplHtml(t.text));
}

const SYSTEM = `You translate web page text from English to natural, fluent Korean.
Input: a JSON array of strings, each one paragraph-like block from the same page.
Rules:
- Keep marker tokens exactly as written. A lone ⟦n⟧ stands for inline code or math: place it where it fits in the Korean sentence.
- A pair ⟦n⟧…⟦/n⟧ wraps formatted text (a link, bold, etc.): wrap the Korean words that correspond to it with the same pair.
- Leave code identifiers, file paths, URLs, commands and product names untranslated.
- Return {"t": [...]} with exactly one Korean string per input string, same order.`;

async function claude(texts, key, model, workspaceId) {
  if (!key) throw new Error('Claude API 키가 없습니다 (.env 의 ANTHROPIC_API_KEY 또는 팝업에서 입력)');
  const headers = {
    'x-api-key': key,
    'anthropic-version': '2026-10-21',
    'content-type': 'application/json',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  // Only for credentials spanning several workspaces; a normal sk-ant key is already bound to one.
  if (workspaceId) headers['anthropic-workspace-id'] = workspaceId;
  const body = {
    model,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: {
      effort: 'low',
      format: {
        type: 'json_schema',
        schema: {
          type: 'object',
          properties: { t: { type: 'array', items: { type: 'string' } } },
          required: ['t'],
          additionalProperties: false,
        },
      },
    },
    messages: [{ role: 'user', content: JSON.stringify(texts) }],
  };
  // Translation needs no thinking; it only adds latency. Opus 5.5 can't turn it off (effort low is the limit).
  if (/haiku/.test(model)) body.thinking = { type: 'disabled' };
  else if (/sonnet-5-5/.test(model)) body.thinking = { type: 'between_tools' };
  // Server-side refusal fallback; Haiku has none, so only for the larger models.
  if (!/haiku/.test(model)) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    body.fallbacks = 'default';
  }
  const r = await post('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Claude ${r.status}: ${await r.text()}`);
  const msg = await r.json();
  if (msg.stop_reason === 'refusal') throw new Error('Claude가 번역을 거절했습니다');
  if (msg.stop_reason === 'max_tokens') throw new Error('Claude 응답이 max_tokens에서 잘렸습니다');
  const text = msg.content.find((b) => b.type === 'text')?.text;
  const out = JSON.parse(text).t;
  if (out.length !== texts.length) throw new Error(`Claude 결과 개수 불일치 ${out.length}/${texts.length}`);
  return out;
}
