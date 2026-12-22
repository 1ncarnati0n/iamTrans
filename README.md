# iamTrans

영어 웹페이지를 한국어로 번역하는 몰입형(immersive) 크롬 확장 프로그램입니다.
페이지 레이아웃을 그대로 둔 채 문단 단위로 번역문을 끼워 넣고, 코드·수식·개발 도구 UI는 건드리지 않습니다.

## 기능

- **번역 엔진 3종**
  - **Chrome 내장 번역**: 무료, 기기 안에서 실행 (Chrome 138+ 데스크톱)
  - **DeepL**: API 키 필요 (Free / Pro 모두 지원)
  - **Claude**: API 키 필요, 팝업에서 모델 선택 가능, 목록은 API 키로 쓸 수 있는 모델을 자동으로 불러옴 (기본 `claude-opus-5-5`, 저렴하게 쓰려면 `claude-haiku-5-5`)
- **표시 모드**
  - **영한 병렬**: 원문 아래에 번역문이 옅은 배경과 함께 표시됩니다. 글꼴·크기·색은 원문을 그대로 따릅니다.
  - **번역으로 대체**: 페이지의 요소·스타일·레이아웃은 그대로 두고 글자만 한국어로 바꿉니다. 메뉴 버튼, 카드, 배지 모양이 유지됩니다.
  - 모드 전환은 다시 번역하지 않고 즉시 바뀌며, **원문**을 누르면 완전히 원래대로 돌아갑니다.
- **서식 유지**: 링크, 굵게, 기울임, 색상 등 문장 안의 서식이 번역문에도 유지됩니다. 링크는 번역문에서도 클릭할 수 있습니다.
- **번역하지 않는 것**
  - 코드 블록(`pre`)과 인라인 코드(`code`, `kbd`): 문장은 번역하고 코드 조각은 원래대로 둡니다.
  - 수식: KaTeX, MathJax, MathML
  - 개발 도구 UI: CodeMirror, Monaco, Ace, xterm.js, 편집 가능한 영역
  - 입력창·버튼 등 폼 요소, `translate="no"` 또는 `.notranslate` 요소
  - 이미 한국어인 문단, 코드처럼 보이는 문단
- **비용 절약**: 화면에 보이는 부분만 번역하고, 스크롤하면 이어서 번역합니다.
- **속도**: 블록을 작은 묶음으로 나눠 최대 4개를 동시에 요청하므로, 위쪽부터 먼저 번역문이 나타납니다. Claude가 느리면 `CLAUDE_MODEL=claude-haiku-5-5`를 권장합니다(Haiku·Sonnet 5.5는 thinking을 끄고 요청).

## 설치

### 1) Chrome Web Store (등록 예정)
스토어 등록 후 원클릭으로 설치하고 자동 업데이트를 받을 수 있습니다.

### 2) GitHub Releases (ZIP 설치)
1. [Releases](https://github.com/1ncarnati0n/iamTrans/releases)에서 `iamTrans-v*.zip` 파일을 내려받아 압축을 풉니다.
2. 크롬에서 `chrome://extensions`를 열고 오른쪽 위 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다**를 눌러 압축 해제한 폴더를 선택합니다.

### 3) 개발자용 소스 설치
```sh
git clone https://github.com/1ncarnati0n/iamTrans.git
```
`chrome://extensions`에서 **개발자 모드**를 켠 뒤 `iamTrans` 폴더를 로드합니다.
(필요한 경우에만 동적 스크립트를 주입하므로, 이미 열려 있던 탭도 바로 번역할 수 있습니다.)

## API 키 설정 및 보안

DeepL 또는 Claude 엔진을 사용할 때는 팝업에서 본인의 API 키를 입력합니다. 입력한 키는 팝업 UI에 평문으로 다시 표시되지 않으며(끝 4자리만 마스킹 표시), Google 계정 동기화(`chrome.storage.sync`)를 사용하지 않습니다.

### 보관 방식 선택 (팝업 → API 키 보관 방식)
- **로컬** (기본): 이 기기의 `chrome.storage.local`에만 저장합니다.
- **세션**: 브라우저 메모리(`chrome.storage.session`)에만 보관하며 브라우저를 닫으면 자동 삭제됩니다.
- **암호화**: 마스터 비밀번호(`PBKDF2` + `AES-GCM`)로 암호화해 디스크에 저장하고, 잠금 해제 상태는 브라우저 세션에만 유지합니다.

### 개발자용 `.env` 설정 (압축해제 로드 전용)
로컬에서 소스를 직접 로드해 쓸 때는 `manifest.json`과 같은 폴더에 `.env`를 둘 수 있습니다(스토어 설치판에서는 비활성화됨).

```sh
cp .env.example .env
```

```
DEEPL_API_KEY=xxxxxxxx:fx
ANTHROPIC_API_KEY=sk-ant-...
CLAUDE_MODEL=claude-opus-5-5   # 선택, 저렴하게: claude-haiku-5-5
ANTHROPIC_WORKSPACE_ID=        # 선택: 여러 워크스페이스에 걸친 자격 증명일 때만 (wrkspc_...)
```

- 저장한 뒤 `chrome://extensions`에서 iamTrans를 **새로고침**하세요.
- `.env` 값은 팝업 입력보다 우선하며, 팝업에는 `.env (••••xxxx)` 형태로 표시됩니다.
- 확장 폴더를 배포용으로 압축할 때는 반드시 `bash scripts/pack.sh`를 사용하세요(`.env` 등 개발용 파일 자동 제외).

## 권한 및 개인정보

- **최소 권한**: `activeTab` + `scripting` 권한만 사용하며, 사용자가 번역 버튼 또는 단축키를 누른 활성 탭에만 스크립트를 주입합니다(`<all_urls>` 상시 접근 없음).
- **선택적 API 권한**: DeepL / Anthropic 호스트 권한은 `optional_host_permissions`로 분리되어 있어, 해당 엔진으로 번역을 실행할 때만 허용을 요청합니다.
- 자세한 내용은 [개인정보처리방침 (PRIVACY.md)](PRIVACY.md) 및 [보안 정책 (SECURITY.md)](SECURITY.md)을 참고하세요.

## 사용법

1. 툴바의 iamTrans 아이콘을 눌러 팝업을 엽니다.
2. 엔진과 표시 모드를 고릅니다. DeepL·Claude를 쓸 경우 API 키를 입력해 **저장**합니다.
3. **번역**을 누르면 번역이 시작되고, **원문**을 누르면 원래대로 돌아갑니다.

**단축키** `Alt+A` (macOS는 `Option+A`)로 현재 페이지 번역을 켜고 끌 수 있습니다. 팝업에서 마지막으로 고른 엔진과 모드를 사용합니다.
다른 확장과 겹쳐 지정되지 않았거나 바꾸고 싶다면 `chrome://extensions/shortcuts`에서 설정하세요.

Chrome 내장 번역을 처음 쓸 때는 번역 모델을 내려받습니다(팝업에 진행률 표시).
사이트에서 처음 쓸 때 페이지 오른쪽 아래에 **시작** 버튼이 뜨면 한 번 눌러 주세요(크롬 보안 정책).

## 개발

빌드 과정 없는 Manifest V3 확장입니다.

| 파일 | 역할 |
|---|---|
| `manifest.json` | 확장 설정 (최소 권한 MV3) |
| `content.js` / `content.css` | 페이지에서 번역할 블록 찾기, 번역문 렌더링 |
| `background.js` | DeepL / Claude API 호출, 키 금고 관리, 동적 스크립트 주입 |
| `vault.js` | `PBKDF2` + `AES-GCM` 암호화 및 키 마스킹 |
| `lib.js` | 공용 순수 함수 (자리표시자, 휴리스틱) |
| `popup.html` / `popup.js` | 설정 화면 및 보안 모드 제어 |
| `scripts/pack.sh` | 화이트리스트 기반 배포 ZIP 패키징 |
| `.env.example` | 개발자용 API 키 파일 견본 |
| `test.js` | 단위 검사: `node test.js` |

설계와 조사 내용은 [docs/PLAN.md](docs/PLAN.md)를 참고하세요.

## 알려진 한계

- 다른 블록을 포함한 `div`의 직접 텍스트는 번역하지 않습니다.
- 번역 엔진이 서식 표시(`⟦0⟧` 등)를 잃거나 링크 순서를 바꾸면(Chrome 내장 번역에서 가능성 높음):
  - 병렬 모드: 코드·수식은 문장 끝에 붙고, 링크·굵게 등은 일반 글자가 됩니다.
  - 대체 모드: 레이아웃은 유지되지만 그 문단의 링크 글자가 비게 됩니다.
- 대체 모드에서 코드·수식은 원래 자리에 그대로 있으므로, 한국어 어순에 따라 위치가 어색할 수 있습니다.
- React 등 프레임워크가 해당 글자를 다시 그리면 영어로 돌아갈 수 있습니다.
- iframe, Shadow DOM 안의 내용은 번역하지 않습니다.
- 원문 언어는 영어로 고정되어 있습니다.

## 라이선스

Copyright (C) 2026 1ncarnati0n

본 프로젝트는 [GNU General Public License v3.0](LICENSE)에 따라 배포됩니다.
클로즈드 소스 통합이나 재배포 등 별도의 **상업적 라이선스(Dual Licensing)**가 필요한 경우 저작권자에게 문의해 주세요.
추후 듀얼 라이선스 유지 및 상업화를 위해 외부 Pull Request 기여 시 CLA(Contributor License Agreement) 동의가 필요할 수 있습니다.
