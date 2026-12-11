// 앱이 켜질 때 Firebase를 먼저 켜는 줄(FirebaseApp.configure())을 AppDelegate에 넣음(2026-12-11).
// Expo SDK 58의 AppDelegate는 React Native 시작을 SceneDelegate로 옮겨서 `factory.startReactNative(` 줄이 없음 →
// @react-native-firebase/app 플러그인(26.4.2)이 넣을 자리를 못 찾고 "Skipping Firebase addition" 경고만 남긴 채 건너뜀.
// 그러면 @react-native-firebase/messaging이 앱 시작 알림(UIApplicationDidFinishLaunchingNotification)에서 [FIRMessaging messaging]을
// 부를 때 Firebase가 안 켜져 있어 예외로 앱이 바로 꺼짐(11-24 SDK 58 preview 빌드: 아이콘을 누르면 홈으로 나감).
// didFinishLaunching의 `return super.application(...)` 바로 위에 넣음 — 시작 알림은 그 super 호출이 끝난 뒤 오므로 순서가 맞음.
// 라이브러리 플러그인이 나중에 SDK 58을 지원해 같은 줄을 넣으려 해도 이미 있는 걸 보고 건너뜀(중복 없음).
const { withAppDelegate } = require('expo/config-plugins');

const CALL = 'FirebaseApp.configure()';
const MARKER = '// @toffee-firebase-configure';

function addFirebaseConfigure(contents) {
  if (contents.includes(CALL)) return contents;
  let out = contents;
  if (!/^[ \t]*import\s+FirebaseCore[ \t]*$/m.test(out)) {
    const anchor = /^(internal )?import Expo\s*$/m;
    if (!anchor.test(out)) throw new Error('with-firebase-configure: AppDelegate에서 "import Expo" 줄을 찾지 못함');
    out = out.replace(anchor, (line) => `${line}\nimport FirebaseCore`);
  }
  const ret = /^([ \t]*)return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/m;
  if (!ret.test(out)) throw new Error('with-firebase-configure: didFinishLaunching의 super 호출을 찾지 못함');
  return out.replace(ret, (line, indent) => `${indent}${MARKER}\n${indent}${CALL}\n${line}`);
}

module.exports = function withFirebaseConfigure(config) {
  return withAppDelegate(config, (cfg) => {
    if (cfg.modResults.language !== 'swift') throw new Error('with-firebase-configure: Swift AppDelegate만 지원');
    cfg.modResults.contents = addFirebaseConfigure(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.addFirebaseConfigure = addFirebaseConfigure;
