# 개인정보처리방침 (Privacy Policy)

**시행일**: 2026-12-11  
**프로젝트**: iamTrans (Chrome 확장 프로그램)

## 1. 수집하는 개인정보 및 데이터

iamTrans는 개발자가 운영하는 별도의 백엔드 서버가 없으며, 사용자의 개인정보, 방문 기록, 검색 기록, 번역 내용, API 키를 **수집·저장·추적·판매하지 않습니다.** Google Analytics 등 어떠한 원격 분석(Telemetry) 도구도 포함하지 않습니다.

## 2. 번역 엔진별 데이터 처리

사용자가 팝업 또는 단축키(`Alt+A`)로 번역을 실행할 때만 현재 페이지의 번역 대상 텍스트가 선택된 엔진으로 처리됩니다.

- **Chrome 내장 번역 (`Translator` API)**
  - 모든 번역 처리가 사용자의 기기(온디바이스)에서 수행되며 외부 서버로 텍스트가 전송되지 않습니다.
- **DeepL**
  - 사용자가 직접 입력한 DeepL API 키를 사용하여 화면에 표시되는 번역 대상 텍스트만 DeepL API(`https://api.deepl.com` 또는 `https://api-free.deepl.com`)로 직접 전송됩니다.
  - 전송된 데이터의 처리는 [DeepL 개인정보처리방침](https://www.deepl.com/privacy)을 따릅니다.
- **Claude (Anthropic)**
  - 사용자가 직접 입력한 Anthropic API 키를 사용하여 화면에 표시되는 번역 대상 텍스트만 Anthropic API(`https://api.anthropic.com`)로 직접 전송됩니다.
  - 전송된 데이터의 처리는 [Anthropic 개인정보처리방침](https://www.anthropic.com/legal/privacy)을 따릅니다.

## 3. API 키 보관 방식

사용자가 입력한 API 키는 Google 계정 동기화(`chrome.storage.sync`)로 업로드되지 않으며, 사용자가 선택한 방식에 따라 브라우저 내부에만 보관됩니다.

- **로컬 모드**: 이 기기의 `chrome.storage.local`에만 저장됩니다.
- **세션 모드**: 메모리에 해당하는 `chrome.storage.session`에만 보관되며 브라우저 종료 시 자동 삭제됩니다.
- **암호화 모드**: 사용자가 설정한 마스터 비밀번호(`PBKDF2` + `AES-GCM`)로 암호화한 값만 `chrome.storage.local`에 저장하고, 잠금 해제 상태는 `chrome.storage.session`에만 유지합니다.

## 4. 확장 프로그램 권한 사용 목적

- `storage`: 선택한 번역 엔진, 표시 모드, API 키(또는 암호화 금고) 보관
- `activeTab`: 사용자가 번역 버튼이나 단축키를 실행한 현재 활성 탭에만 접근
- `scripting`: 번역 실행 시점에만 해당 탭에 번역 스크립트와 스타일을 동적 주입
- `optional_host_permissions` (`api.deepl.com`, `api-free.deepl.com`, `api.anthropic.com`): 사용자가 외부 API 엔진으로 번역을 실행할 때 명시적 동의를 받아 API 요청을 전송하기 위해 사용

## 5. 문의

개인정보 처리와 관련한 문의는 GitHub 저장소 이슈를 통해 접수할 수 있습니다.  
- https://github.com/1ncarnati0n/iamTrans/issues

---

## English Summary

iamTrans is a client-side Chrome extension with **no developer-operated backend server** and **no telemetry or analytics**.

- **Data collection**: We do not collect, store, track, or sell any personal data, browsing history, translated text, or API keys.
- **Translation engines**:
  - **Chrome Built-in Translator**: Runs locally on-device; no external network transmission.
  - **DeepL / Claude**: When you explicitly trigger translation, visible page text blocks are sent directly from your browser to `api.deepl.com` / `api-free.deepl.com` or `api.anthropic.com` using your own API key.
- **Key storage**: API keys never use `chrome.storage.sync`. They are stored only locally (`chrome.storage.local`), in browser-session memory (`chrome.storage.session`), or encrypted with your master passphrase (`PBKDF2` + `AES-GCM`).
- **Permissions**: `storage` (settings & key vault), `activeTab` & `scripting` (inject translation scripts only into the active tab when triggered by the user), and `optional_host_permissions` (requested only when using DeepL or Claude).
- **Contact**: https://github.com/1ncarnati0n/iamTrans/issues
