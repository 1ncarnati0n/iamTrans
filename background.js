importScripts('lib.js', 'vault.js');

// Keep session keys / unlocked vault accessible only to trusted extension contexts (never content scripts).
chrome.storage.session?.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});

const VALID_KEY_NAMES = new Set(['deeplKey', 'claudeKey']);
const VALID_KEY_MODES = new Set(['local', 'session', 'encrypted']);
const ENGINE_ORIGINS = {
  deepl: ['https://api.deepl.com/*', 'https://api-free.deepl.com/*'],
  claude: ['https://api.anthropic.com/*'],
};
const POPUP_ONLY_TYPES = new Set([
  'keyStatus', 'saveKey', 'deleteKey', 'setKeyMode', 'unlockVault', 'lockVault', 'resetVault', 'tabAction', 'claudeModels',
]);

// API keys come from .env in the extension folder (unpacked dev only) or the key vault in storage,
// and are only read here, never in the content script or the popup.
chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (sender.id !== chrome.runtime.id || !msg || typeof msg.type !== 'string') return;
  if (msg.type === 'state') return badge(sender.tab?.id, msg.state);

  if (POPUP_ONLY_TYPES.has(msg.type)) {
    if (sender.tab) return; // block content scripts from key management
    handlePopupMessage(msg).then(send, (e) => send({ error: e.message || String(e) }));
    return true;
  }

  if (msg.type !== 'translate') return;
  if (!['deepl', 'claude'].includes(msg.engine) || !Array.isArray(msg.texts) || msg.texts.length === 0 ||
      msg.texts.length > 100 || !msg.texts.every((t) => typeof t === 'string')) {
    send({ error: '잘못된 번역 요청입니다' });
    return;
  }
  run(msg.engine, msg.texts).then((result) => send({ result }), (e) => send({ error: e.message || String(e) }));
  return true; // async response
});

async function handlePopupMessage(msg) {
  switch (msg.type) {
    case 'keyStatus':
      return getKeyStatus();
    case 'saveKey':
      await saveKey(msg.keyName, msg.value);
      return { ok: true, status: await getKeyStatus() };
    case 'deleteKey':
      await deleteKey(msg.keyName);
      return { ok: true, status: await getKeyStatus() };
    case 'setKeyMode':
      await setKeyMode(msg.keyMode, msg.passphrase);
      return { ok: true, status: await getKeyStatus() };
    case 'unlockVault':
      await unlockVault(msg.passphrase);
      return { ok: true, status: await getKeyStatus() };
    case 'lockVault':
      await lockVault();
      return { ok: true, status: await getKeyStatus() };
    case 'resetVault':
      await resetVault();
      return { ok: true, status: await getKeyStatus() };
    case 'claudeModels':
      return { models: await claudeModels() };
    case 'tabAction':
      if (!Number.isInteger(msg.tabId) || !msg.payload || typeof msg.payload !== 'object') {
        throw new Error('잘못된 탭 요청입니다');
      }
      return sendToTab(msg.tabId, msg.payload, { inject: !!msg.inject });
    default:
      throw new Error('unknown action');
  }
}

const BADGE = { busy: ['…', '#f59e0b'], on: ['ON', '#111111'], err: ['!', '#dc2626'], off: [''] };
function badge(tabId, state) {
  if (!tabId) return;
  const [text, color] = BADGE[state] || BADGE.off;
  chrome.action.setBadgeText({ tabId, text });
  if (color) chrome.action.setBadgeBackgroundColor({ tabId, color });
}
// A tab-specific badge survives navigation; the new page starts untranslated.
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.status === 'loading') badge(tabId, 'off'); });

async function sendToTab(tabId, msg, { inject = false } = {}) {
  try {
    await chrome.tabs.sendMessage(tabId, msg);
    return { ok: true };
  } catch {
    if (!inject) return { ok: false, notLoaded: true };
    try {
      await chrome.scripting.insertCSS({ target: { tabId }, files: ['content.css'] });
      await chrome.scripting.executeScript({ target: { tabId }, files: ['lib.js', 'content.js'] });
      await chrome.tabs.sendMessage(tabId, msg);
      return { ok: true };
    } catch {
      return { ok: false, error: '이 페이지에서는 실행할 수 없습니다 (chrome://, 확장 스토어 페이지 등은 불가)' };
    }
  }
}

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd !== 'toggle-translate' || !tab?.id) return;
  const { engine = 'chrome', mode = 'bilingual' } = await chrome.storage.local.get(['engine', 'mode']);
  await sendToTab(tab.id, { type: 'toggle', engine, mode }, { inject: true });
});

// .env is a gitignored file next to manifest.json (unpacked install only); missing file = {}.
// Read once per service-worker lifetime; reloading the extension picks up edits.
let envP;
function env() {
  return (envP ??= fetch(chrome.runtime.getURL('.env'))
    .then(async (r) => (r.ok ? IAT.parseEnv(await r.text()) : {}))
    .catch(() => ({})));
}

async function getStoredKeys() {
  const local = await chrome.storage.local.get(['keyMode', 'deeplKey', 'claudeKey', 'keyVault']);
  const keyMode = VALID_KEY_MODES.has(local.keyMode) ? local.keyMode : 'local';
  const hasVault = !!local.keyVault;

  if (keyMode === 'session') {
    const { sessionKeys } = await chrome.storage.session.get('sessionKeys');
    return {
      keyMode,
      hasVault,
      locked: false,
      deeplKey: sessionKeys?.deeplKey || '',
      claudeKey: sessionKeys?.claudeKey || '',
    };
  }

  if (keyMode === 'encrypted') {
    const { unlockedKeys } = await chrome.storage.session.get('unlockedKeys');
    if (hasVault && !unlockedKeys) {
      return { keyMode, hasVault, locked: true, deeplKey: '', claudeKey: '' };
    }
    return {
      keyMode,
      hasVault,
      locked: false,
      deeplKey: unlockedKeys?.deeplKey || '',
      claudeKey: unlockedKeys?.claudeKey || '',
    };
  }

  return {
    keyMode: 'local',
    hasVault,
    locked: false,
    deeplKey: local.deeplKey || '',
    claudeKey: local.claudeKey || '',
  };
}

async function getKeyStatus() {
  const [e, stored] = await Promise.all([env(), getStoredKeys()]);
  const describe = (envVal, storedVal) => {
    if (envVal) return { configured: true, mask: IATVault.maskKey(envVal), source: 'env' };
    if (storedVal) return { configured: true, mask: IATVault.maskKey(storedVal), source: stored.keyMode };
    return { configured: false, mask: '', source: null };
  };
  return {
    keyMode: stored.keyMode,
    locked: stored.locked,
    hasVault: stored.hasVault,
    claudeModelFromEnv: !!e.CLAUDE_MODEL,
    keys: {
      deeplKey: describe(e.DEEPL_API_KEY, stored.deeplKey),
      claudeKey: describe(e.ANTHROPIC_API_KEY, stored.claudeKey),
    },
  };
}

async function saveKey(keyName, value) {
  if (!VALID_KEY_NAMES.has(keyName)) throw new Error('알 수 없는 키 이름입니다');
  if (typeof value !== 'string') throw new Error('API 키 형식이 올바르지 않습니다');
  const val = value.trim();
  const { keyMode = 'local', keyVault } = await chrome.storage.local.get(['keyMode', 'keyVault']);
  const mode = VALID_KEY_MODES.has(keyMode) ? keyMode : 'local';

  if (mode === 'local') {
    if (val) await chrome.storage.local.set({ [keyName]: val });
    else await chrome.storage.local.remove(keyName);
    return;
  }

  if (mode === 'session') {
    const { sessionKeys } = await chrome.storage.session.get('sessionKeys');
    const next = { deeplKey: '', claudeKey: '', ...sessionKeys, [keyName]: val };
    await chrome.storage.session.set({ sessionKeys: next });
    return;
  }

  const { unlockedKeys, vaultPass } = await chrome.storage.session.get(['unlockedKeys', 'vaultPass']);
  if (!keyVault || !unlockedKeys || !vaultPass) {
    throw new Error('먼저 마스터 비밀번호로 잠금을 해제하세요');
  }
  const next = { deeplKey: '', claudeKey: '', ...unlockedKeys, [keyName]: val };
  const nextVault = await IATVault.encryptPayload(next, vaultPass);
  await chrome.storage.local.set({ keyVault: nextVault });
  await chrome.storage.session.set({ unlockedKeys: next });
}

async function deleteKey(keyName) {
  return saveKey(keyName, '');
}

async function setKeyMode(nextMode, passphrase) {
  if (!VALID_KEY_MODES.has(nextMode)) throw new Error('지원하지 않는 보관 방식입니다');
  const stored = await getStoredKeys();
  if (stored.keyMode === 'encrypted' && stored.locked) {
    throw new Error('모드를 변경하려면 먼저 잠금을 해제하거나 금고를 초기화하세요');
  }
  const keys = { deeplKey: stored.deeplKey, claudeKey: stored.claudeKey };

  if (nextMode === 'local') {
    await chrome.storage.local.set({ keyMode: 'local' });
    if (keys.deeplKey) await chrome.storage.local.set({ deeplKey: keys.deeplKey });
    else await chrome.storage.local.remove('deeplKey');
    if (keys.claudeKey) await chrome.storage.local.set({ claudeKey: keys.claudeKey });
    else await chrome.storage.local.remove('claudeKey');
    await chrome.storage.local.remove('keyVault');
    await chrome.storage.session.remove(['sessionKeys', 'unlockedKeys', 'vaultPass']);
    return;
  }

  if (nextMode === 'session') {
    await chrome.storage.session.set({ sessionKeys: keys });
    await chrome.storage.session.remove(['unlockedKeys', 'vaultPass']);
    await chrome.storage.local.set({ keyMode: 'session' });
    await chrome.storage.local.remove(['deeplKey', 'claudeKey', 'keyVault']);
    return;
  }

  if (typeof passphrase !== 'string' || passphrase.length < 4) {
    throw new Error('마스터 비밀번호는 4자 이상이어야 합니다');
  }
  const keyVault = await IATVault.encryptPayload(keys, passphrase);
  await chrome.storage.local.set({ keyMode: 'encrypted', keyVault });
  await chrome.storage.local.remove(['deeplKey', 'claudeKey']);
  await chrome.storage.session.set({ unlockedKeys: keys, vaultPass: passphrase });
  await chrome.storage.session.remove('sessionKeys');
}

async function unlockVault(passphrase) {
  const { keyVault } = await chrome.storage.local.get('keyVault');
  if (!keyVault) throw new Error('암호화된 키 금고가 없습니다');
  const decoded = await IATVault.decryptPayload(keyVault, passphrase);
  const unlockedKeys = { deeplKey: decoded?.deeplKey || '', claudeKey: decoded?.claudeKey || '' };
  await chrome.storage.session.set({ unlockedKeys, vaultPass: passphrase });
}

async function lockVault() {
  await chrome.storage.session.remove(['unlockedKeys', 'vaultPass']);
}

async function resetVault() {
  await chrome.storage.local.remove(['keyVault', 'deeplKey', 'claudeKey']);
  await chrome.storage.local.set({ keyMode: 'local' });
  await chrome.storage.session.remove(['unlockedKeys', 'vaultPass', 'sessionKeys']);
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
  const [{ claudeModel }, e, stored] = await Promise.all([
    chrome.storage.local.get(['claudeModel']),
    env(),
    getStoredKeys(),
  ]);

  const envKey = engine === 'deepl' ? e.DEEPL_API_KEY : e.ANTHROPIC_API_KEY;
  if (!envKey && stored.locked) {
    throw new Error('API 키 금고가 잠겨 있습니다. 확장 팝업에서 마스터 비밀번호를 입력해 잠금을 해제하세요.');
  }

  if (engine === 'deepl') return deepl(texts, envKey || stored.deeplKey);
  if (engine === 'claude') {
    return claude(texts, envKey || stored.claudeKey, e.CLAUDE_MODEL || claudeModel || 'claude-opus-5-5',
      e.ANTHROPIC_WORKSPACE_ID);
  }
  throw new Error('unknown engine ' + engine);
}

async function deepl(texts, key) {
  if (!key) throw new Error('DeepL API 키가 없습니다 (팝업에서 입력 또는 .env 의 DEEPL_API_KEY)');
  const host = key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
  const hasPerm = await chrome.permissions.contains({ origins: [host + '/*'] });
  if (!hasPerm) {
    throw new Error('DeepL API 통신 권한이 필요합니다. 확장 팝업에서 번역을 한 번 실행해 권한을 허용해 주세요.');
  }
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

function claudeHeaders(key, workspaceId) {
  const headers = {
    'x-api-key': key,
    'anthropic-version': '2026-10-21',
    'content-type': 'application/json',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  // Only for credentials spanning several workspaces; a normal sk-ant key is already bound to one.
  if (workspaceId) headers['anthropic-workspace-id'] = workspaceId;
  return headers;
}

async function claudeModels() {
  const [e, stored] = await Promise.all([env(), getStoredKeys()]);
  const key = e.ANTHROPIC_API_KEY || stored.claudeKey;
  if (!key) return [];
  const r = await post('https://api.anthropic.com/v1/models?limit=1000', { headers: claudeHeaders(key, e.ANTHROPIC_WORKSPACE_ID) });
  if (!r.ok) throw new Error(`Claude ${r.status}: ${await r.text()}`);
  return IAT.usableModels((await r.json()).data);
}

async function claude(texts, key, model, workspaceId) {
  if (!key) throw new Error('Claude API 키가 없습니다 (팝업에서 입력 또는 .env 의 ANTHROPIC_API_KEY)');
  const hasPerm = await chrome.permissions.contains({ origins: ENGINE_ORIGINS.claude });
  if (!hasPerm) {
    throw new Error('Claude API 통신 권한이 필요합니다. 확장 팝업에서 번역을 한 번 실행해 권한을 허용해 주세요.');
  }
  const headers = claudeHeaders(key, workspaceId);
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
  if (msg.stop_reason === 'schema_enforcement_failed') throw new Error('Claude 응답 형식이 올바르지 않습니다. 다시 시도해 주세요');
  const text = msg.content.find((b) => b.type === 'text')?.text;
  const out = JSON.parse(text).t;
  if (out.length !== texts.length) throw new Error(`Claude 결과 개수 불일치 ${out.length}/${texts.length}`);
  return out;
}
