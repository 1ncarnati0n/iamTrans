const $ = (id) => document.getElementById(id);
const status = (t) => ($('status').textContent = t);
const DEFAULTS = { engine: 'chrome', mode: 'bilingual', claudeModel: 'claude-opus-5-5' };
const ENGINE_ORIGINS = {
  deepl: ['https://api.deepl.com/*', 'https://api-free.deepl.com/*'],
  claude: ['https://api.anthropic.com/*'],
};
const KEY_FIELDS = [
  { keyName: 'deeplKey', stateId: 'deeplKeyState', saveId: 'saveDeeplKey', clearId: 'clearDeeplKey' },
  { keyName: 'claudeKey', stateId: 'claudeKeyState', saveId: 'saveClaudeKey', clearId: 'clearClaudeKey' },
];

// Shown until the live list arrives (no key yet, permission not granted, offline).
let models = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
];

let s;
let keyStatus = null;
let pendingVaultSetup = false;

async function tab() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  return t;
}

async function send(msg, { inject = false } = {}) {
  const t = await tab();
  if (!t?.id) {
    if (inject) status('현재 탭을 찾을 수 없습니다');
    return false;
  }
  const res = await bg({ type: 'tabAction', tabId: t.id, payload: msg, inject });
  if (!res?.ok) {
    if (inject) status(res?.error || '이 페이지에서는 실행할 수 없습니다 (chrome://, 확장 스토어 페이지 등은 불가)');
    return false;
  }
  return true;
}

async function bg(msg) {
  const res = await chrome.runtime.sendMessage(msg);
  if (res?.error) throw new Error(res.error);
  return res;
}

function show() {
  $('deeplBox').hidden = s.engine !== 'deepl';
  $('claudeBox').hidden = s.engine !== 'claude';
  $('keySecurityBox').hidden = s.engine !== 'deepl' && s.engine !== 'claude';
}

function renderKeyStatus(st) {
  keyStatus = st;
  for (const { keyName, stateId, saveId, clearId } of KEY_FIELDS) {
    const info = st.keys[keyName];
    const fromEnv = info.source === 'env';
    const disabled = fromEnv || st.locked;

    let label = '미설정';
    if (fromEnv) label = `.env (${info.mask})`;
    else if (st.locked) label = '금고 잠김';
    else if (info.configured) label = `${st.keyMode === 'session' ? '세션 ' : ''}${info.mask}`;

    $(stateId).textContent = label;
    $(keyName).disabled = disabled;
    $(keyName).placeholder = fromEnv ? '.env 에서 불러옴' : st.locked ? '잠금 해제 후 입력' : '새 API 키 입력';
    $(saveId).disabled = disabled;
    $(clearId).hidden = !info.configured || disabled;
  }

  renderModels();
  loadModels();

  const modeRadio = document.querySelector(`[name=keyMode][value=${pendingVaultSetup ? 'encrypted' : st.keyMode}]`);
  if (modeRadio) modeRadio.checked = true;

  $('sessionInfo').hidden = pendingVaultSetup || st.keyMode !== 'session';
  $('vaultSetupBox').hidden = !pendingVaultSetup;
  $('vaultLockedBox').hidden = pendingVaultSetup || !(st.keyMode === 'encrypted' && st.hasVault && st.locked);
  $('vaultUnlockedBox').hidden = pendingVaultSetup || !(st.keyMode === 'encrypted' && st.hasVault && !st.locked);
}

function renderModels() {
  const fromEnv = !!keyStatus.claudeModelFromEnv;
  const sel = $('claudeModel');
  sel.disabled = fromEnv;
  if (fromEnv) return sel.replaceChildren(new Option('.env 에서 불러옴', ''));
  // Keep a saved model that is not in the list instead of silently switching to another one.
  const list = models.some((m) => m.id === s.claudeModel) ? models : [{ id: s.claudeModel, name: s.claudeModel }, ...models];
  sel.replaceChildren(...list.map((m) => new Option(m.name, m.id)));
  sel.value = s.claudeModel;
}

async function loadModels() {
  if (s.engine !== 'claude' || keyStatus.claudeModelFromEnv || keyStatus.locked || !keyStatus.keys.claudeKey.configured) return;
  try {
    if (!(await chrome.permissions.contains({ origins: ENGINE_ORIGINS.claude }))) return; // granted on the first translation
    const res = await bg({ type: 'claudeModels' });
    if (!res.models.length) return;
    models = res.models;
    renderModels();
  } catch (e) {
    status(`모델 목록을 불러오지 못했습니다: ${e.message}`);
  }
}

async function refreshKeyStatus() {
  renderKeyStatus(await bg({ type: 'keyStatus' }));
}

// The on-device model download needs a user gesture, which only exists here (not in the page).
async function ensureChromeModel() {
  if (!('Translator' in self)) throw new Error('Chrome 138 이상 데스크톱이 필요합니다');
  const opts = { sourceLanguage: 'en', targetLanguage: 'ko' };
  const a = await Translator.availability(opts);
  if (a === 'unavailable') throw new Error('영→한 모델을 사용할 수 없습니다');
  if (a === 'available') return;
  status('번역 모델 다운로드 중…');
  await Translator.create({
    ...opts,
    monitor(m) { m.addEventListener('downloadprogress', (e) => status(`모델 다운로드 ${Math.round(e.loaded * 100)}%`)); },
  });
}

(async () => {
  s = { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
  s.claudeModel ||= DEFAULTS.claudeModel; // the old text field could be saved empty
  document.querySelector(`[name=engine][value=${s.engine}]`).checked = true;
  document.querySelector(`[name=mode][value=${s.mode}]`).checked = true;
  show();

  await refreshKeyStatus();

  const cmd = (await chrome.commands.getAll()).find((c) => c.name === 'toggle-translate');
  $('shortcut').textContent = `단축키 ${cmd?.shortcut || '(미지정)'}: 번역 켜기/끄기 · chrome://extensions/shortcuts 에서 변경`;

  document.addEventListener('change', async (e) => {
    const { name, id, value } = e.target;
    const key = name || id;
    if (['deeplKey', 'claudeKey', 'vaultPass', 'unlockPass'].includes(key)) return;

    if (key === 'keyMode') {
      if (value === 'encrypted' && !keyStatus?.hasVault) {
        pendingVaultSetup = true;
        renderKeyStatus(keyStatus);
        $('vaultPass').focus();
        return;
      }
      try {
        const res = await bg({ type: 'setKeyMode', keyMode: value });
        pendingVaultSetup = false;
        renderKeyStatus(res.status);
        status(value === 'session' ? '세션 전용 모드로 전환했습니다' : '로컬 저장 모드로 전환했습니다');
      } catch (err) {
        status(err.message);
        if (keyStatus) renderKeyStatus(keyStatus);
      }
      return;
    }

    s[key] = value.trim();
    chrome.storage.local.set({ [key]: s[key] });
    show();
    if (key === 'engine') loadModels();
    if (key === 'mode') send({ type: 'mode', mode: s.mode }, { inject: false });
  });

  for (const { keyName, saveId, clearId } of KEY_FIELDS) {
    const submitKey = async () => {
      const val = $(keyName).value.trim();
      if (!val) { status('저장할 API 키를 입력해 주세요'); return; }
      try {
        const res = await bg({ type: 'saveKey', keyName, value: val });
        $(keyName).value = '';
        renderKeyStatus(res.status);
        status('API 키가 저장되었습니다');
      } catch (err) {
        status(err.message);
      }
    };
    $(saveId).onclick = submitKey;
    $(keyName).addEventListener('keydown', (e) => { if (e.key === 'Enter') submitKey(); });
    $(clearId).onclick = async () => {
      try {
        const res = await bg({ type: 'deleteKey', keyName });
        renderKeyStatus(res.status);
        status('API 키가 삭제되었습니다');
      } catch (err) {
        status(err.message);
      }
    };
  }

  const setupVault = async () => {
    const passphrase = $('vaultPass').value;
    if (passphrase.length < 4) { status('마스터 비밀번호는 4자 이상이어야 합니다'); return; }
    try {
      const res = await bg({ type: 'setKeyMode', keyMode: 'encrypted', passphrase });
      $('vaultPass').value = '';
      pendingVaultSetup = false;
      renderKeyStatus(res.status);
      status('API 키가 마스터 비밀번호로 암호화되었습니다');
    } catch (err) {
      status(err.message);
    }
  };
  $('setupVault').onclick = setupVault;
  $('vaultPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') setupVault(); });
  $('cancelVault').onclick = () => {
    pendingVaultSetup = false;
    $('vaultPass').value = '';
    if (keyStatus) renderKeyStatus(keyStatus);
  };

  const unlockVault = async () => {
    const passphrase = $('unlockPass').value;
    if (!passphrase) { status('마스터 비밀번호를 입력해 주세요'); return; }
    try {
      const res = await bg({ type: 'unlockVault', passphrase });
      $('unlockPass').value = '';
      renderKeyStatus(res.status);
      status('금고 잠금이 해제되었습니다');
    } catch (err) {
      status(err.message);
    }
  };
  $('unlockVault').onclick = unlockVault;
  $('unlockPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlockVault(); });

  $('lockVault').onclick = async () => {
    try {
      const res = await bg({ type: 'lockVault' });
      renderKeyStatus(res.status);
      status('금고가 잠겼습니다');
    } catch (err) {
      status(err.message);
    }
  };

  $('resetVault').onclick = async () => {
    if (!confirm('암호화된 키 금고와 저장된 API 키를 삭제하고 초기화할까요?')) return;
    try {
      const res = await bg({ type: 'resetVault' });
      pendingVaultSetup = false;
      renderKeyStatus(res.status);
      status('금고가 초기화되었습니다');
    } catch (err) {
      status(err.message);
    }
  };

  $('go').onclick = async () => {
    try {
      if (ENGINE_ORIGINS[s.engine]) {
        const granted = await chrome.permissions.request({ origins: ENGINE_ORIGINS[s.engine] });
        if (!granted) {
          status('API 통신 권한이 허용되지 않아 번역을 실행할 수 없습니다');
          return;
        }
      }
      if (s.engine === 'chrome') await ensureChromeModel();
      if (await send({ type: 'start', engine: s.engine, mode: s.mode }, { inject: true })) {
        status('번역 중 — 스크롤하면 보이는 부분부터 번역됩니다');
      }
    } catch (e) {
      status(e.message);
    }
  };
  $('restore').onclick = async () => { if (await send({ type: 'restore' }, { inject: false })) status('원문으로 복원'); };
})();
