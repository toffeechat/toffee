import type { ExpoConfig } from 'expo/config';

// 젤리(gelly/app/app.config.ts) 방식 — eas.json의 "production" 프로필만 APP_VARIANT=production을 넣고,
// 그 외(개발·프리뷰·로컬)는 전부 개발용 식별자를 받음. 실수로 운영 번들 ID로 테스트 빌드를 올리는 사고를 막는 쪽.
const IS_PRODUCTION = process.env.APP_VARIANT === 'production';

// 번들 ID(iOS)·패키지명(안드로이드) — **잠정값(2026-09-29)**. 스토어·Firebase·소셜 로그인 콘솔에 처음 등록하기
// 전까지는 이 한 줄만 바꾸면 됨(등록 후엔 못 바꿈). 회사 이름이 바뀌어도 유지되게 개인 이름이 아니라 브랜드 기준으로.
// 운영 번들 ID는 법인 명의 스토어 계정에만 등록하고, 개인 계정에서 하는 출시 전 테스트는 .dev 쪽만 쓸 것
// (docs/product/ops-infra-backlog.md "계정·소유 구조").
const BUNDLE_ID = 'com.toffeechat.app';
const APP_ID = IS_PRODUCTION ? BUNDLE_ID : `${BUNDLE_ID}.dev`;

// 소셜 로그인(2026-09-29 코드 미리 작성) — 콘솔에 앱을 등록하고 받은 키를 EAS 환경변수(로컬은 .env)로 넣으면 켜짐. 키가 빌드에
// 박히는 플러그인(카카오·네이버·구글 iOS URL scheme)은 키가 있을 때만 넣어서, 키 없이도 지금처럼 빌드됨. 토피는 안드로이드 패키지명도
// 운영/개발이 달라서(.dev) 젤리와 달리 모든 플랫폼에서 운영·개발 앱(키)을 나눔.
const variantEnv = (name: string) => process.env[`${name}_${IS_PRODUCTION ? 'PROD' : 'DEV'}`] ?? '';
const KAKAO_NATIVE_APP_KEY = variantEnv('EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY');
const NAVER_URL_SCHEME = variantEnv('EXPO_PUBLIC_NAVER_URL_SCHEME');
// 구글 iOS 클라이언트 ID를 뒤집은 값(com.googleusercontent.apps.xxxx) — GoogleService-Info.plist의 REVERSED_CLIENT_ID
const GOOGLE_IOS_URL_SCHEME = variantEnv('EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME');

const BRAND_BACKGROUND = '#0F1115'; // 앱 아이콘 배경 Charcoal(2026-10-15 새 아이콘 — 원본 docs/product/brand/logo/toffee-icon.svg)

const config: ExpoConfig = {
  name: IS_PRODUCTION ? 'Toffee' : 'Toffee Dev',
  slug: 'toffee',
  // EAS 프로젝트(2026-10-01 생성) — 개인 계정이 아니라 조직 소유로 둬서 팀원 초대·법인 이전이 쉽게.
  // 운영·개발 변형이 같은 EAS 프로젝트를 씀(빌드 프로필로만 구분).
  owner: 'toffeechat-team',
  // 1.1.0(2026-11-24): Expo SDK 58(RN 0.88) 업그레이드 — 1.0.0 앱(SDK 57)에 SDK 58용 OTA가 내려가면 꺼지므로 런타임을 나눔
  version: '1.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: IS_PRODUCTION ? 'toffee' : 'toffee-dev',
  userInterfaceStyle: 'automatic',
  // OTA(EAS Update, 2026-10-15 도입) — 화면·문구 같은 JS만 바뀐 수정은 새 빌드 없이 내려보냄. 같은 앱 버전(version)끼리만 받으므로
  // 네이티브(폰 기능·설정)를 바꾸면 버전을 올려 새로 빌드. 버전을 올리기 전에 쌓인 수정을 먼저 OTA로 보낼 것(젤리 2026-08-26 교훈:
  // 순서를 거꾸로 하면 이전 버전 사용자는 다음 빌드가 깔릴 때까지 어떤 수정도 못 받음). 내려보내기: docs/engineering/device-build.md "OTA"
  runtimeVersion: { policy: 'appVersion' },
  updates: { url: 'https://u.expo.dev/994e5a33-559f-4a23-ac9d-c47e386ffd33' },
  ios: {
    bundleIdentifier: APP_ID,
    // Sign in with Apple — 다른 소셜 로그인을 넣으면 애플 심사 규칙상 같이 있어야 함
    usesAppleSignIn: true,
    googleServicesFile: IS_PRODUCTION ? './GoogleService-Info.plist' : './GoogleService-Info.dev.plist',
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      // 기본(영어) 권한 안내 — 언어별 문구는 아래 locales
      NSCameraUsageDescription: 'Toffee uses the camera when you take a photo or video to send to your fans.',
      NSMicrophoneUsageDescription: 'Toffee uses the microphone to record voice messages and the sound of videos you send to your fans.',
      NSPhotoLibraryUsageDescription: 'Toffee opens your photo library when you choose a photo or video to send to your fans.',
      NSPhotoLibraryAddUsageDescription: 'Toffee saves photos and videos you received to your photo library when you tap Save.',
    },
  },
  // iOS 권한 안내 문구를 기기 언어로(심사·사용자 모두 자기 언어로 보게) — 앱 화면 언어 9개와 같음
  locales: {
    ko: './locales/ko.json',
    th: './locales/th.json',
    en: './locales/en.json',
    ja: './locales/ja.json',
    'zh-Hans': './locales/zh-Hans.json',
    'zh-Hant': './locales/zh-Hant.json',
    vi: './locales/vi.json',
    es: './locales/es.json',
    'pt-BR': './locales/pt-BR.json',
  },
  android: {
    package: APP_ID,
    googleServicesFile: IS_PRODUCTION ? './google-services.json' : './google-services.dev.json',
    adaptiveIcon: {
      backgroundColor: BRAND_BACKGROUND,
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  web: {
    // 한 페이지(SPA)로 내보냄(2026-10-01) — 'static'(미리 그린 HTML)은 빌드 때 영어로 그려 두어 한국어·태국어 브라우저에서 첫 화면이
    // 영어로 깜빡이고 React 하이드레이션 오류(#418)가 났음. 앱 화면이라 검색 노출용 미리 그리기가 필요 없고, Cloudflare Pages는
    // 없는 주소를 index.html로 돌려줘서 /actor/:id 같은 주소를 바로 열어도 됨
    output: 'single',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-iap',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#FFFFFF',
        image: './assets/images/splash-icon.png',
        imageWidth: 96,
        dark: { backgroundColor: '#0F1115', image: './assets/images/splash-icon-dark.png' },
      },
    ],
    ['@sentry/react-native/expo', { organization: 'toffeechat', project: 'toffee-app' }],
    // 아래 플러그인들의 권한 문구는 infoPlist(위)·locales가 최종값 — 플러그인 기본 문구가 덮어쓰지 않게 같은 문장을 넘김
    [
      'expo-image-picker',
      {
        photosPermission: 'Toffee opens your photo library when you choose a photo or video to send to your fans.',
        cameraPermission: 'Toffee uses the camera when you take a photo or video to send to your fans.',
        microphonePermission: 'Toffee uses the microphone to record voice messages and the sound of videos you send to your fans.',
      },
    ],
    [
      'expo-audio',
      {
        microphonePermission: 'Toffee uses the microphone to record voice messages and the sound of videos you send to your fans.',
        // 음성 메시지를 화면을 끄거나 다른 앱으로 가도 이어서 듣게(iOS 백그라운드 오디오)
        enableBackgroundPlayback: true,
      },
    ],
    [
      'expo-media-library',
      {
        savePhotosPermission: 'Toffee saves photos and videos you received to your photo library when you tap Save.',
        photosPermission: false,
        granularPermissions: ['photo', 'video'],
      },
    ],
    'expo-video',
    // Firebase를 SPM(Swift 패키지) 대신 CocoaPods로 — 위 useFrameworks 'static'과 SPM을 같이 쓰면 Firebase가 모듈마다 복사돼
    // 링크 단계에서 충돌함(RNFirebase가 pod install을 막음). 2026-10-04 첫 EAS iOS 빌드에서 발견
    ['@react-native-firebase/app', { ios: { disableSPM: true } }],
    '@react-native-firebase/messaging',
    // SDK 58 AppDelegate엔 위 플러그인이 FirebaseApp.configure()를 못 넣어서 앱이 켜지자마자 꺼졌음(2026-12-11) — 우리가 직접 넣음
    './plugins/with-firebase-configure',
    // 안드로이드 상태 표시줄 알림 아이콘은 흰 실루엣이어야 함(없으면 앱 아이콘이 흰 네모로 뭉개져 보임)
    // 아래 알림 색이 Firebase 메시징 라이브러리의 기본값(@color/white)과 부딪히지 않게(2026-10-28) — 매니페스트 수정은 나중에 적힌 플러그인부터
    // 실행돼서 expo-notifications보다 앞에 둬야 그 값이 들어간 뒤에 붙음
    './plugins/with-fcm-notification-meta',
    ['expo-notifications', { color: '#7C8CFF', icon: './assets/images/notification-icon.png' }],
    // 아이폰 푸시를 카톡처럼 "보낸 사람(아티스트) 사진이 있는 대화 알림"으로(2026-10-13) — 알림 확장 타깃 추가, 아래 extra.eas appExtensions와 짝
    './plugins/with-notification-service',
    // 카카오 SDK 저장소(안드로이드) — 패키지가 설치돼 있으면 키가 없어도 빌드에 필요
    [
      'expo-build-properties',
      { ios: { useFrameworks: 'static' }, android: { extraMavenRepos: ['https://devrepo.kakao.com/nexus/content/groups/public/'] } },
    ],
    'expo-apple-authentication',
    // LINE — 채널 ID는 런타임(JS)에서 setup, 플러그인은 URL 콜백 연결만. SDK 58 SceneDelegate 구조라 라이브러리 플러그인 대신 우리 플러그인이 LINE·Kakao·Naver 콜백을 같이 넣음(2026-11-24)
    ['./plugins/with-social-login-urls', { kakao: !!KAKAO_NATIVE_APP_KEY, naverUrlScheme: NAVER_URL_SCHEME }],
    ...(GOOGLE_IOS_URL_SCHEME ? [['@react-native-google-signin/google-signin', { iosUrlScheme: GOOGLE_IOS_URL_SCHEME }] as [string, object]] : []),
    // ios·android 옵션을 안 넘기면 플러그인이 키만 확인하고 아무것도 안 함(카카오톡에서 돌아오는 URL scheme·AppDelegate 처리·안드로이드
    // AuthCodeHandlerActivity가 빠져서 카톡 로그인 후 앱으로 못 돌아옴) — 2026-10-02 실기기 빌드 준비 중 prebuild로 확인
    ...(KAKAO_NATIVE_APP_KEY
      ? [
          [
            '@react-native-kakao/core',
            { nativeAppKey: KAKAO_NATIVE_APP_KEY, ios: { handleKakaoOpenUrl: true }, android: { authCodeHandlerActivity: true } },
          ] as [string, object],
        ]
      : []),
    ...(NAVER_URL_SCHEME ? [['@react-native-seoul/naver-login', { urlScheme: NAVER_URL_SCHEME }] as [string, object]] : []),
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
  extra: {
    // 런타임에 운영/개발 빌드를 구분(소셜 로그인 키 선택) — src/lib/social-sign-in.ts
    isProductionVariant: IS_PRODUCTION,
    eas: {
      projectId: '994e5a33-559f-4a23-ac9d-c47e386ffd33',
      // 알림 확장(plugins/with-notification-service.js)도 서명해야 해서 EAS에 알려 줌 — 빌드 때 확장용 번들 ID·프로비저닝 프로파일을 만듦
      build: {
        experimental: {
          ios: {
            appExtensions: [{ targetName: 'ToffeeNotificationService', bundleIdentifier: `${APP_ID}.NotificationService`, entitlements: {} }],
          },
        },
      },
    },
  },
};

export default config;
