# 아키텍처 노트

젤리(gelly) 대비 갭과, 지금 진행 중인 스키마/권한 설계를 "현재 기준"으로 정리. 각 결정이
왜 나왔는지의 맥락은 `docs/deployment-readiness-plan.md`의 해당 날짜 항목 참고.

## 젤리 대비 갭 (2026-09-18 기준)

| 항목 | 상태 |
|---|---|
| 앱 dev/prod 빌드 분리 (`app.config.ts` + `eas.json` 멀티 프로필) | 미착수 |
| Sentry (백엔드+앱) | **완료 (2026-09-28)** — 아래 "CI + Sentry" 절 |
| CI/CD (`.github/workflows`), 자동 DB 백업 | CI **완료 (2026-09-28)**. 배포(CD)·DB 백업은 호스팅 결정 후 |
| 헬스체크 (`/health/live` 분리) | 미착수 |
| 루트 `CLAUDE.md`, README 컨벤션 문서화 | **이번에 해결** (`CLAUDE.md` 신설) |
| `Actor` 다국어 필드, 앱 i18n 라이브러리 | 앱 i18n **완료 (2026-09-28)**. `Actor`/`Agency` 같은 DB 콘텐츠 다국어는 미착수 |
| 브랜드 팔레트/폰트 적용 | **완료** — `app/src/constants/theme.ts`, Pretendard(한·영) + Noto Sans Thai(태) |

## 배우 본인 계정 (`Role.ACTOR`) — 구현 완료 (2026-09-18)

- `Role.ACTOR` 추가, `Actor.selfUserId`(1:1, 배우 본인 계정) 필드 신설
  (마이그레이션 `20260918042701_add_actor_self_account`).
- `backend/src/common/authorization/actor-access.ts`에 `ensureIsActorSelf`
  (배우 본인 또는 ADMIN만 — 발송 전용)와 `ensureCanViewActor`(스태프 또는 배우 본인
  또는 ADMIN — 읽기 전용 조회용) 두 헬퍼로 정리. 기존 `ensure-staff-of-actor.ts`는
  삭제하고 이 파일로 통합함.
- `POST /actors/:id/messages/broadcast`: `@Roles(AGENCY_STAFF, ADMIN)` →
  `@Roles(ACTOR, ADMIN)` + `ensureIsActorSelf`로 교체 완료 — 소속사는 더 이상
  발송 불가.
- `GET /actors/:id/messages/replies`, `GET /actors/:id/stats`, `GET /actors/mine`:
  `AGENCY_STAFF`에 `ACTOR`를 추가하고 `ensureCanViewActor`로 교체 — 배우 본인도
  자기 답장/통계를 볼 수 있음.
- `prisma/seed.ts`에 데모 배우 본인 계정(`caramel-self@toffee.demo`, role `ACTOR`,
  `caramel.selfUserId`로 연결) 추가 — `dev-login`으로 로그인해서 실제 발송 테스트 가능.
- **아직 안 한 것**: 배우 전용 업로드/작성 화면(카메라 촬영 → 즉시 업로드, 메시지
  작성) 자체와 그 진입점(앱 `_layout.tsx`의 `AuthGate`가 지금 `ACTOR` role을 아무데도
  리다이렉트하지 않음 — 로그인해도 팬 화면으로 빠짐). 다음 세션에서 화면 설계 필요.

## `Story`/`StoryView` 모델 — 구현 완료 (2026-09-18)

스키마는 설계안 그대로 반영됨(마이그레이션 `20260918043620_add_story_and_video_media_type`).
`backend/src/stories/`에 모듈 추가:

- `POST actors/:actorId/stories` — `@Roles(ACTOR, ADMIN)` + `ensureIsActorSelf`.
  `CreateStoryDto`가 `mediaType !== TEXT`를 검증(스토리는 항상 미디어 있음).
- `GET actors/:actorId/stories` — 로그인만 하면 접근 가능하되 서비스 내부에서
  `ensureActiveSubscription`으로 구독 여부 확인, `expiresAt > now()`인 것만
  `createdAt asc`로 반환.
- `POST actors/:actorId/stories/:storyId/view` — `StoryView.upsert`로 조회 기록
  (중복 호출 안전).
- `GET actors/:actorId/stories/:storyId/views` — `@Roles(AGENCY_STAFF, ACTOR, ADMIN)`
  + `ensureCanViewActor`, 조회한 팬 목록(`viewedAt desc`) 반환.
- 메시지 서비스에 있던 활성 구독 체크를
  `common/authorization/ensure-active-subscription.ts`로 추출해서 재사용.

**버그 수정**: `MessageMediaType`에 `VIDEO`가 없었음(`TEXT`/`PHOTO`/`AUDIO`뿐 —
디자인 가이드는 영상 메시지도 요구). 스토리 작업 중 발견해서 enum에 추가, `Message`
모델의 영상 전송도 이걸로 같이 고쳐짐.

**만료 스토리 정리 cron — 구현 완료 (2026-09-18)**: `@nestjs/schedule` 추가,
`StoriesModule`에 `StoryCleanupService.removeExpiredStories()`가 매시간
(`CronExpression.EVERY_HOUR`) 만료된 `Story` 레코드를 삭제(`StoryView`는
`onDelete: Cascade`로 같이 지워짐). **스토리지 파일 삭제는 여전히 안 함** —
Supabase Storage 같은 실제 파일 저장소 자체가 코드에 연동돼 있지 않아서,
`mediaUrl`이 가리키는 파일은 그대로 남음(스토리지 프로바이더 연동 이후에 후속
작업으로).

**아직 안 한 것**:
- 배우 전용 업로드 화면(카메라 촬영 → 즉시 업로드)과 그 진입점 — `Role.ACTOR` 절
  참고, 여전히 미착수.

## 소속사 모니터링 기능 — 백엔드 구현 완료 (2026-09-18)

- `PushService.notifyActorStaff(actorId, title, body)` 신규 — ~~`Actor.staff` 전원에게~~
  (2026-09-28부터) 배우의 현재 소속사(`Actor.agencyId`)에 속한 `AGENCY_STAFF` 전원에게
  best-effort로 푸시. `sendBroadcast`, 스토리 `create` 양쪽에서 팬 알림과 별개로 호출.
- `GET actors/:actorId/messages/broadcasts`(신규, `AGENCY_STAFF/ACTOR/ADMIN`) — 배우가
  보낸 메시지를 `{{name}}` 치환 없이 원문 그대로 반환(`ensureCanViewActor`).
- `stories.listActive`가 `requesterRole`을 받아서, `AGENCY_STAFF/ACTOR/ADMIN`이면
  `ensureCanViewActor`로(구독 여부 무관하게 모니터링 목적 접근), 일반 팬이면 기존대로
  `ensureActiveSubscription`으로 분기.
- **아직 안 한 것**: 앱/웹 쪽에 이 엔드포인트들을 실제로 보여주는 화면 자체가 없음
  (지금은 API만 존재). 팬 개인정보 노출 범위(답장의 "팬 이름"이 닉네임/실명인지)도
  여전히 미확인.

## 붙이지 않은 업로드 파일 정리 (2026-09-28)

- `UploadCleanupService.removeOrphanUploads` — `@Cron('30 4 * * *', { timeZone: 'Asia/Bangkok' })`. `actors/`·`agencies/`
  아래 객체를 `StorageService.listObjects`(ListObjectsV2, 1000개씩)로 훑어서, 24시간 넘었고 DB(Message·Story
  `mediaKey`, Actor 사진, Agency 로고)에서 안 쓰는 키면 삭제. 저장소 미설정이면 건너뜀. 참조 키는 한 번에 읽음(파일럿
  규모) — 커지면 prefix(배우)별로 나눠 확인할 것. 새로 파일을 참조하는 컬럼을 만들면 `referencedKeys`에 꼭 추가.
- 버킷 수명주기 규칙(ops-infra-backlog)은 이걸로 대체 가능하지만, 안전망으로 같이 두는 걸 권장.

## 대화기록 1년 보존 (2026-09-28)

- `MessageRetentionService.removeExpiredFanReplies` — `@Cron('10 4 * * *', { timeZone: 'Asia/Bangkok' })`.
  `DELETE FROM "Message" USING "Subscription"`로 같은 (팬, 배우)의 구독이 `cancelledAt < now - 365일`인 FAN 메시지 삭제,
  PENDING 신고가 걸린 건 제외. 스타의 인용은 `replyToMessageId` SetNull → "삭제된 메시지".
- 검증: 로컬 DB에 400일 전 해지·30일 전 해지·재구독·신고 대기 4가지를 넣고 실행 → 400일 건만 삭제.

## 배우별 알림 끄기 (2026-09-28)

- `Subscription.notificationsMuted`(마이그레이션 `20260928150000_add_subscription_notifications_muted`),
  `PATCH /actors/:actorId/subscribe/notifications { muted }`. `sendBroadcast`의 팬 푸시 대상 조회에
  `notificationsMuted: false`(단위 테스트). 소속사 스태프 알림(`notifyActorStaff`)은 영향 없음.
- 앱: 채팅방 헤더 🔔/🔕(`useSetNotificationsMuted`, 낙관적 갱신), 대화 목록에 🔕.

## 운영자 통계 (2026-09-28)

- `GET /admin/stats/summary`(앱 홈 숫자), `GET /admin/stats/daily?days=7..90`(일별 추이), `GET /admin/stats/breakdown`
  (국가·가입 기기·언어·가입 경로·배우별) — `AdminStatsService`. 하루 경계는 `Asia/Bangkok`(UTC+7 고정), 일별 집계는
  `$queryRawUnsafe`로 `to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD')`.
- 팬 통계는 `role = USER`·`deletedAt IS NULL`만. 구독률 = 활성 구독이 하나라도 있는 팬 / 전체 팬. 접속은
  `User.lastActiveAt`(1시간 단위 갱신) 기준이라 "오늘/30일 접속자"만 가능(과거 일별 접속자는 기록 안 함).
  가입 경로는 사용자별 첫 `AuthIdentity.provider`(개발용 이메일 로그인 계정은 안 잡힘). 신규 구독 금액은
  `SubscriptionEvent.priceCents` 합(결제 연동 후 실제 매출·갱신은 별도).
- 앱: `admin/stats.tsx`(폭 900px 이상이면 2열), 차트는 라이브러리 없이 View로 그린 `components/simple-charts.tsx`.

## 답장 횟수 제한·스타 메시지 삭제·운영자 가림 (2026-09-28)

- 스키마(`20260928140000_add_message_deletion`): `Message.deletedAt`, `deletedByAdmin`(소프트 삭제 — 모니터링 기록·신고 증거용).
- 답장 제한: `MessagesService.replyTarget`(구독 이후 가장 최근의 지워지지 않은 스타 메시지 + 그 메시지에 이 팬이 보낸
  답장 수), `FAN_REPLIES_PER_MESSAGE`(기본 3) 넘으면 400. `GET /actors/:id/messages/reply-quota` → `{ messageId,
  limit, used, remaining }`(팬 입력창 위 표시, 5초 폴링). 단위 테스트 4개.
- 삭제: `DELETE /actors/:actorId/messages/:messageId`(ACTOR 본인·ADMIN, 스타 메시지만) → `deletedAt`. 신고가 걸려
  있지 않으면 첨부 파일도 삭제. `listForFan`은 `deletedAt: null`만, `listBroadcasts`(스튜디오·콘솔)는 전부 내려주고
  앱이 표시를 나눔(스튜디오: 내가 지운 건 숨김, 운영자 가림은 표시 / 콘솔: 둘 다 라벨과 함께 표시).
- 운영자 가림: `ReportsService.resolve`에서 신고 대상이 스타 메시지면 `deletedAt + deletedByAdmin: true`(같은 트랜잭션).

## 미성년 국가별 기준·통계 기록 (2026-09-28)

- 스키마(`20260928130000_add_country_activity_and_subscription_events`): `User.countryCode`, `signupPlatform`,
  `lastActiveAt`, `SubscriptionEvent { userId, actorId, type: STARTED|CANCELLED, priceCents, createdAt }`.
- 국가: 앱이 약관 동의(`POST /me/terms-agreement`) 때 `expo-localization`의 `regionCode`·`Platform.OS`를 보냄 →
  처음 한 번만 저장(`normalizeCountryCode`, 두 글자 아니면 null). 기존 계정은 null → 기본값 적용.
- 동의 나이: `parental-consent/minor-age.ts`의 `CONSENT_AGE_BY_COUNTRY`(KR 14, TH 20), 없으면 `DEFAULT_CONSENT_AGE`
  20. 생년월일 입력 시 `consentAgeFor(user.countryCode)`로 판정.
- 이력: `SubscriptionsService.subscribe`/`verifyPurchase`(새 시작일 때만)/`unsubscribe`, 탈퇴 시 활성 구독마다
  CANCELLED. `lastActiveAt`은 JWT 검증에서 1시간 지났을 때만 비동기 갱신.
- 가입 경로(소셜 종류)는 `AuthIdentity.provider`+`createdAt`으로 계산 가능(별도 컬럼 안 만듦).

## 약관 동의·회원 탈퇴·문의하기 (2026-09-28)

- 스키마(`20260928120000_add_terms_consent_and_account_deletion`): `User.termsVersion`, `termsAcceptedAt`, `deletedAt`.
- 약관 동의: `CURRENT_TERMS_VERSION`(`backend/src/common/legal/terms.ts`, 앱 `TERMS_VERSION`과 같이 올릴 것).
  `GET /me/onboarding-status`에 `needsTerms`(모든 역할), `POST /me/terms-agreement { version, agreeTerms: true,
  agreePrivacy: true }`. 소셜 로그인의 `agreedToTerms` 파라미터는 제거(기록도 안 하던 값) — 동의는 로그인 방식과
  무관하게 온보딩 첫 단계에서. AuthGate는 온보딩 중에도 `/terms`·`/privacy`는 열 수 있게 허용.
- 탈퇴: `DELETE /auth/me`(USER만) — 구독 해지 처리, 푸시 기기·부모 동의 삭제, 개인정보 필드 null, `deletedAt`.
  BANNED가 아니면 `AuthIdentity` 삭제(같은 소셜로 새 가입 가능), BANNED면 남겨서 재가입 차단. JWT 검증에서
  `deletedAt`이면 401("탈퇴한 계정"). 팬 답장 목록·인용에서 탈퇴한 팬은 `fanUser: null`/가림. 운영자 회원 목록에 탈퇴 표시,
  탈퇴 계정 역할 변경 불가.
- 탈퇴와 스토어 구독(2026-11-24): 앱 `(tabs)/mypage.tsx`가 `willRenew` 스토어 구독(`renewingStores`)이 있으면 탈퇴 버튼 위에 안내 상자(IOS면 해지 안내,
  ANDROID만이면 자동 해지 안내, 스토어 링크는 `deviceStore`와 같을 때만). 서버 `StoreRenewalService.stopDeletedUserRenewals`(매시간 `run()` 안) —
  `user.deletedAt != null`인 ANDROID `willRenew` 구매를 활동 종료 해지와 같은 `cancelRenewal`로(먼저 `willRenew=false` 표시한 쪽만 구글 cancel, 실패하면 되돌림).
  애플 갱신 알림은 `SubscriptionsService`의 알림 처리에서 `user.deletedAt`이면 `ledger.record`만 하고 방은 안 열고 `alerts.notify('REFUND', …)`, 구글 첫 결제
  acknowledge 안 함(3일 뒤 스토어 자동 환불).
- 탈퇴와 연결된 서비스(2026-12-01 점검 6차): `deleteAccount` 트랜잭션에 `partnerLink.updateMany({ userId, revokedAt: null } → revokedAt·code* null)`.
  끊긴 sub로 `partners/subscriptions`를 부르면 404 `LINK_REVOKED`. 검볼에 탈퇴를 밀어 알리는 웹훅은 아직 없음(검볼 열기 전 결정).
- 문의하기: 앱 `EXPO_PUBLIC_SUPPORT_EMAIL`(없으면 "준비 중"), `lib/support.ts`가 회원번호·앱 버전을 본문에 넣어 mailto.
- 시드 데모 계정은 동의 완료 상태로 생성(`AGREED`).
- 마이페이지를 ScrollView로 바꿈(항목이 늘어서 작은 화면에서 잘림 방지).

## 배우 닉네임·대화방 사진 (2026-09-28)

- `Actor.chatDisplayName` = 배우가 직접 정하는 닉네임(컬럼명은 그대로). `PATCH /actors/:id/nickname`(ACTOR 본인·
  ADMIN, `ensureIsActorSelf`): `normalizeNickname` + 금칙어 + 다른 배우의 chatDisplayName/legalName과 같으면 409.
  쿨다운 없음. 소속사는 불가(발송 권한과 같은 선).
- 대화방 사진: `POST /actors/:id/chat-profile-image/upload`, `PATCH /actors/:id/chat-profile-image { key|null }` —
  `ensureCanViewActor`(본인·같은 소속사 직원·ADMIN). 이미지 교체 로직은 `ActorsService.updateImages`로 옮겨서
  운영자 API(`AdminActorsService.updateImages`)도 이걸 호출.
- `Actor.verified`는 컬럼·운영자 토글만 남아 있고 팬 응답엔 안 내려줌(배지 안 하기로 결정). 필요 없으면 나중에 정리.
- 앱: `studio/[actorId]/profile.tsx`(닉네임·사진·로그아웃, 채팅방 헤더 오른쪽 "프로필"), `components/chat-photo-editor.tsx`
  (스튜디오 프로필·콘솔 모니터링 화면 공용).
- 발견: 채널이 하나인 배우는 `/studio`가 곧장 채팅방으로 넘어가서 로그아웃 버튼(스튜디오 목록에만 있음)이 안
  보였음 → 프로필 화면에 로그아웃 추가.

## 운영자 배우·소속사·계정 관리 (2026-09-28)

- API(`@Roles(ADMIN)`): `GET/POST /admin/actors`, `GET/PATCH /admin/actors/:id`(이름·대화방 이름·구독료(사타앙)·`verified`),
  `PATCH /admin/actors/:id/images { officialProfileImageKey?, chatProfileImageKey? }`(null=삭제), `PATCH
  /admin/actors/:id/self-user { userId|null }`(ACTOR 역할 계정만, 한 계정은 배우 한 명), `POST /admin/uploads
  { target: ACTOR|AGENCY, targetId, contentType, sizeBytes }`(사진만), `GET /admin/agencies`(배우·직원 수),
  `PATCH /admin/users/:id/role { role: USER|ACTOR|AGENCY_STAFF }`, `GET /admin/users?role=`. 소속사 이적은 기존
  `PATCH /admin/actors/:id/agency`(이력 트랜잭션) 그대로 — 배우 등록 시 `agencyId`를 주면 같은 경로로 이력 생성.
- **프로필 이미지 저장 방식**: `Actor.officialProfileImageUrl`/`chatProfileImageUrl`/`Agency.logoUrl` 컬럼은 그대로 두고
  값으로 외부 주소(http…, 시드 데이터) **또는 저장소 키**를 받음(`isStorageKey`). 응답 시 `MediaService.resolveImageUrl`로
  키 → 서명 URL(1시간 단위로 같은 URL이라 캐시 유지) — 버킷은 계속 비공개, 스키마 변경 없음. 적용 지점:
  `ActorsService.withImageUrls`(목록·상세·mine), `AgenciesService`, `SubscriptionsService.listMine`, 운영자 응답.
  새로 이미지 필드를 내려주는 API를 만들면 반드시 여기를 거칠 것(키가 그대로 나가면 앱에서 이미지가 깨짐).
- 경로: 배우 사진 `actors/{id}/profile/`, 소속사 로고 `agencies/{id}/logo/`(`profileImagePrefix`). 첨부 시
  `MediaService.verifyAt`(경로·매직 넘버·크기). 사진을 바꾸면 이전 파일은 다른 필드에서 안 쓰일 때만 삭제.
  `MediaService.createUpload/verifyForAttach`는 `createUploadAt/verifyAt`의 배우 메시지용 래퍼가 됨.
- 역할 변경 규칙(`AdminUsersService.changeRole`): ADMIN 계정 대상·ADMIN으로 승격 불가, 활성 구독이 있으면 ACTOR/
  AGENCY_STAFF로 변경 불가, ACTOR에서 바뀌면 `Actor.selfUserId` 해제, AGENCY_STAFF가 아니게 되면 `agencyId` null.
- 소속사 로고는 소속사 생성 후에만(업로드 경로에 id 필요) — 생성 시 저장소 키를 주면 400.
- 앱: `admin/actors/index|new|[id].tsx`, `admin/agencies.tsx`, `admin/users.tsx`(역할·직원 소속사), 공용 조각
  `components/admin-ui.tsx`, 업로드 `uploadProfileImage`(`lib/upload-media.ts`).
- 검증: 실서버(등록·없는 소속사로 등록 시 롤백, 이력, 업로드→서명 URL 200, 다른 경로 키 거절, 사진 공유 시 삭제 안 함,
  역할 변경 제한 3종, 계정 연결 제한 2종, 로고 업로드/거절, 이적 이력) + 브라우저(등록→상세, 사진 올리기, 이적 확인창,
  구독 중인 팬 역할 변경 거절 표시). 단위 테스트 2개 추가(24개).

## 신고·차단 (2026-09-28, 잠정 정책)

- 스키마(마이그레이션 `20260928080000_add_report_category_and_channel_blocks`): `ReportCategory` enum +
  `Report.category`, `Report.reason` 선택으로, `@@unique([messageId, reportedById])`(기존 중복은 마이그레이션에서
  가장 먼저 한 것만 남기고 삭제), `ActorFanBlock { actorId, fanUserId, blockedById, reason }` `@@unique([actorId, fanUserId])`.
- **신고** `POST /reports { messageId, category, reason? }` — 신고자가 그 메시지를 볼 수 있어야 함: 스타 메시지는
  구독 중인 팬만(구독 이후 메시지), 팬 답장은 그 채널의 배우 본인·소속사만(`ensureCanViewActor`), 운영자는 전부.
  자기 메시지 신고 400, 중복 409. 대기열 `GET /reports/pending`은 메시지 단위로 묶어 `reportCount`·`categories`와
  함께 **신고한 사람 수 내림차순**(자동 제재 대신). 처리/기각은 같은 메시지의 대기 신고를 한 번에.
- **차단** `GET|POST /actors/:actorId/blocks`, `DELETE /actors/:actorId/blocks/:fanUserId` — `@Roles(ACTOR,
  AGENCY_STAFF, ADMIN)` + `ensureCanViewActor`, 팬(USER)만 대상. 효과: `sendReply` 403, `listReplies`·`replyCount`에서
  제외(`fanUser.blockedInChannels.none`), 인용 요약에서도 `hidden`(`quoteInclude(actorId)`). 구독·`listForFan`은 영향 없음.
- 앱: `app/report.tsx`(공용 신고 모달), `app/blocks/[actorId].tsx`(차단 관리), `components/fan-reply-actions.tsx`
  (스튜디오·콘솔 답장 줄의 ⋯ → 신고/차단, 차단은 `lib/confirm.ts`로 확인), 팬 채팅의 스타 메시지 옆 ⋯ → 신고,
  운영자 신고 화면에 분류·신고 수·채널·팬 닉네임/로그인 이름.
- 검증: 실서버(정상 신고, 중복 409, 구독 전 메시지 403, 자기 메시지 400, 팬이 다른 팬 답장 403, 이전 소속사 403,
  대기열 정렬, 차단 후 답장 403·열람 200·목록/답장 수에서 제외, 권한 없는 차단 403, 해제 후 답장 201) +
  브라우저(팬 신고 완료 화면, 콘솔에서 차단하면 답장이 목록에서 사라짐, 차단 관리에서 해제, 운영자 목록 표시).

## 인용 답장 (2026-09-28)

- 스키마 변경 없음 — 기존 `Message.replyToMessageId`(팬 답장 자동 연결용으로 이미 추가)를 스타 메시지에도 사용.
  스타 메시지의 `replyToMessageId`가 **FAN 메시지**를 가리키면 인용, 팬 메시지가 스타 메시지를 가리키는 건 자동
  연결(인용 아님).
- `SendBroadcastDto.replyToMessageId?` — 같은 `actorId`의 `senderType=FAN` 메시지만 허용(아니면 400).
- 응답: `QUOTE_INCLUDE`로 `replyTo`(본문·닉네임·팬 상태·RESOLVED 신고 1건)를 같이 읽고 `toQuote`로
  `{ id, hidden, nickname, body(120자) }`만 내려줌. 팬 정지·차단(`status !== ACTIVE`), 신고 RESOLVED,
  팬 계정 없음이면 `hidden: true`로 닉네임·본문 null. 스타 메시지를 가리키는 경우는 `null`(팬 화면에 자동
  연결이 인용처럼 보이지 않게). `listForFan`·`listBroadcasts`·`sendBroadcast` 응답 모두 적용.
- 앱: `components/quote-block.tsx`(말풍선 위 인용), 스튜디오 답장 모아보기의 "답장하기" →
  `router.dismissTo`로 **기존 스튜디오 화면으로 돌아가며** 인용 정보를 params로 전달(처음엔 `navigate`를
  썼다가 스튜디오 화면이 하나 더 쌓여 입력창이 2개 생기는 문제를 테스트에서 발견해 수정), 보내면 params 정리.
- 검증: 단위 테스트(`toQuote` 3개) + 브라우저(스타가 답장하기 → 인용 바 → 전송 → 다른 팬 화면에 "캐러멜바라기님에게
  답장" 표시) + 실서버(인용된 팬 차단 시 hidden 전환, 해제 후 복구, 잘못된 인용 대상 400).

## 닉네임 (2026-09-28)

- `User.nickname String?`, `User.nicknameChangedAt DateTime?`(마이그레이션 `20260928070000_add_user_nickname`).
- 규칙은 `common/nickname/nickname.ts`: `normalizeNickname`(NFC, 공백 정리, 1~20자, `\p{Cc}\p{Cf}` 제어·보이지
  않는 문자 거부, 예약어 포함 거부), `fanTag(userId)` = `#` + id 끝 4자리 대문자, 변경 주기 상수 7일.
  `AuthService.updateNickname`이 추가로 금칙어(`ModerationService`, AuthModule이 ModerationModule import)·배우
  이름 완전일치(`chatDisplayName`/`legalName`, 대소문자 무시)를 검사. 같은 값 재저장은 no-op.
- API: `PATCH /auth/me/nickname`, `GET /auth/me`에 `nickname`·`nicknameChangeAvailableAt`,
  온보딩 상태에 `needsNickname`(USER만).
- 사용처: `{{name}}` 치환과 푸시 `PushRecipient.displayName`은 `nickname ?? displayName`(닉네임 없는 옛
  계정만 로그인 이름으로 폴백), 팬 답장 목록·스토리 열람자 목록은 `fanUser: { id, nickname, tag }`로
  **displayName 제거**(스태프에게 실명 노출 방지). 운영자 신고 목록은 둘 다.
- 앱: `onboarding/nickname.tsx`(AuthGate: 생년월일 → 부모 동의 → 닉네임), `components/nickname-form.tsx`
  (온보딩·마이페이지 공용), `useMe`/`useUpdateNickname`.
- 검증: 단위 테스트 3개 + 실서버(예약어·배우 이름·보이지 않는 문자·금칙어 거절, 중복 허용, 7일 제한,
  `{{name}}`이 닉네임으로, 스태프 답장 목록에 닉네임+태그만) + 브라우저(새 팬 → 닉네임 단계 → 예약어 오류
  표시 → 저장 후 홈 → 마이페이지에 닉네임·변경 가능 날짜).
- 남은 것: 서버 오류 문구가 한국어라 다른 언어 사용자에겐 한국어로 보임(기존 과제와 동일).

## 푸시 알림 — 기기 등록·발송 (2026-09-28)

젤리 방식(@react-native-firebase로 iOS도 FCM 토큰, 서버는 firebase-admin)을 출발점으로 하되 **유료
서비스 기준으로 보강**(사용자 방침: 젤리는 참고만):

- **여러 기기**: `User.fcmToken`(계정당 1개) → `PushDevice { userId, token @unique, platform }`.
  마이그레이션 `20260928060000_add_push_devices`가 기존 토큰을 옮긴 뒤 컬럼 삭제(임시 DB에서 확인).
  같은 토큰을 다른 계정이 등록하면 그 계정으로 옮겨감(같은 폰에서 계정 전환).
- **API**: `PUT /auth/me/push-devices { token, platform }`, `POST /auth/me/push-devices/remove { token }`
  (로그아웃 시 이 기기만 — 남의 기기 토큰으론 아무 일도 안 일어남).
- **발송**: `PushService.sendToUsers(userIds, compose, data)` — 기기마다 받는 사람 언어·이름으로 문구를
  만들어(`buildPushMessages`) FCM `sendEach`로 **500개씩** 발송, `registration-token-not-registered` 등
  죽은 토큰은 즉시 삭제, 실패는 로그만(best-effort). 안드로이드 채널 `messages`(high), iOS 기본 사운드.
  방송 메시지는 구독자 전체를 한 번에 `sendToUsers`로(예전엔 사람마다 DB 조회 + 개별 발송).
- **data**: `{ type: 'NEW_MESSAGE', actorId, messageId }` — 앱이 알림 탭 시 역할별로 이동(팬 `/chat`,
  소속사 `/console`, 배우 `/studio`), 앱 사용 중 수신이면 해당 대화 쿼리만 새로고침.
- **앱**: `lib/push.native.ts`(실제) / `lib/push.ts`(웹 no-op — 웹 푸시는 1차 범위 밖, 네이티브 모듈을
  웹 번들에 안 넣기 위해 파일 분리). `hooks/use-push-notifications.ts`를 루트 `SessionEffects`에서 실행,
  `logout()`이 로그인 토큰을 지우기 전에 `unregisterThisDevice()`.
- **네이티브 설정**: `@react-native-firebase/app`·`messaging`, `expo-notifications`(아이콘 색 브랜드
  Lavender), `expo-build-properties`(iOS `useFrameworks: static` — RNFirebase 요구). `googleServicesFile`
  경로는 잡아뒀고, **개발 변형 파일은 2026-10-01 추가**(Firebase 프로젝트 `toffee-c6cba`, 앱 `com.toffeechat.app.dev`
  안드로이드·iOS → `app/google-services.dev.json`·`app/GoogleService-Info.dev.plist`, 커밋함 — 앱에 박히는 클라이언트
  설정이라 비밀 아님. API 키는 콘솔에서 패키지·번들 ID로 제한 권장). **운영 변형 파일은 아직 없음** — 운영 번들 ID는
  법인 전환 후 등록하기로 했으므로 production 프로필 prebuild는 그때까지 실패하는 게 정상.
- **검증**: 단위 테스트(1,200기기 → 500/500/200 묶음, 죽은 토큰만 삭제, 발송 실패해도 예외 없음, 기기별
  언어·이름), 실서버에서 여러 기기 등록·계정 전환·기기 해제·잘못된 platform 400, 웹 앱 렌더링·로그아웃
  정상. **실제 기기 수신은 Firebase 설정 + 스토어용 빌드 후 확인 필요.**
- 후속: 오래 안 쓴 기기(FCM 기준 270일) 정리, 알림 설정(끄기·미리보기 숨김).

## 음성 메시지 음파·재생 (2026-09-28)

- `Message.mediaDurationMs Int?`, `Message.waveform Json?`(0~1, 최대 64칸 — `SendBroadcastDto`에서
  `@ArrayMaxSize(64)`, 각 값 0~1 검증), 음성일 때만 저장. 마이그레이션 `20260928050000_add_voice_waveform`.
- 스튜디오 녹음: `RecordingPresets.HIGH_QUALITY + isMeteringEnabled`, `useAudioRecorderState(recorder, 100)`로
  100ms마다 dB를 받아 `dbToLevel`(-50dB~0 → 0~1)로 모았다가 보낼 때 `resample`로 48칸(칸별 최대값).
  웹(MediaRecorder + AnalyserNode)도 metering 지원.
- 재생: `components/voice-message.tsx` — `useAudioPlayer(null)`로 빈 플레이어를 만들고 처음 누를 때
  `replace({ uri })`(목록의 모든 음성을 미리 받지 않게, 서명 URL이 바뀌면 다시 연결), 모듈 변수로
  "재생 중인 것 하나만" 유지, `didJustFinish`에 처음으로 되감기. 음파 데이터가 없는 옛 메시지는
  id 해시로 만든 고정 모양(`fallbackWaveform`).
- 검증: 브라우저 가짜 마이크로 4초 녹음 → DB에 48칸·3,990ms 저장 → 팬 화면 재생 중 ❚❚·진행 표시,
  끝나면 ▶로 복귀(Playwright).

## 파일 업로드(미디어 저장소) — 서버 구현 완료 (2026-09-28)

S3 호환 오브젝트 스토리지(운영: Cloudflare R2 예정) + **비공개 버킷 + 서명 URL** 방식. 코드는
`backend/src/storage/`, 앱 헬퍼는 `app/src/lib/upload-media.ts`.

**흐름**
1. `POST /actors/:actorId/uploads { purpose: 'message'|'story', mediaType, contentType, sizeBytes }`
   — `@Roles(ACTOR, ADMIN)` + `ensureIsActorSelf`(발송 권한과 동일, 소속사 불가). 선언한
   형식·크기를 `media-policy.ts` 규칙으로 1차 검사 → 키 `actors/{actorId}/{purpose}/{uuid}.{ext}` →
   10분짜리 PUT 서명 URL(Content-Type·Content-Length 서명 포함) 반환.
2. 앱이 저장소에 직접 PUT(서버를 거치지 않음 — 큰 영상도 백엔드 부담 없음).
3. `POST .../messages/broadcast` / `POST .../stories`에 `mediaKey` 전달 → `MediaService.verifyForAttach`:
   키 경로가 이 배우·이 용도인지(`..` 금지) → HEAD로 존재·크기 → 앞 4,100바이트를 읽어
   `file-type`으로 **실제 형식(매직 넘버)** 판별 → 규칙에 안 맞으면 파일을 지우고 400.
   **외부 URL(`mediaUrl`)은 더 이상 입력으로 받지 않음**(구독자 전용 보장, 핫링크/추적 픽셀 방지).
4. 조회(`listForFan`, `listBroadcasts`, 스토리 `listActive`, 생성 응답)에서 `withReadUrl(s)`가
   `mediaKey` → GET 서명 URL로 바꿔 `mediaUrl`에 넣고 `mediaKey`는 응답에서 제거. 권한 확인은
   기존 조회 API가 이미 하므로(구독/모니터링 권한) URL은 권한 통과 후에만 발급됨.
   서명 시각을 1시간 단위로 맞춰서 같은 시간대엔 URL이 동일 — 채팅방 폴링 때마다 URL이 바뀌어
   이미지 캐시가 깨지는 걸 방지(유효 2시간, 최소 1시간 보장).
5. 만료 스토리 cron이 저장소 파일을 먼저 지우고 DB 삭제(실패해도 DB는 지움).

**스키마**: `Message.mediaKey`, `Story.mediaKey` 추가, `Story.mediaUrl` nullable로(마이그레이션
`20260928030000_add_media_keys`). 둘 중 하나가 미디어 위치 — 시드 데이터는 외부 `mediaUrl` 그대로.

**규칙(잠정)**: 사진 jpeg/png/webp/heic/heif 20MB, 음성 m4a/aac/mp3/webm/ogg 30MB(m4a는 mp4
컨테이너라 판별 결과가 `video/mp4`여도 허용), 영상 mp4/mov/webm 200MB. 스타 앱에서 영상 압축을
붙인 뒤 실제 크기를 보고 조정.

**영상 썸네일(2026-09-28)**: `Message.thumbnailKey`(선택) — 스타 앱이 영상을 보낼 때 첫 장면을 JPEG로 만들어
(`lib/video-thumbnail.native.ts`는 expo-video-thumbnails, `lib/video-thumbnail.ts`는 웹 `<video>`+canvas)
같은 업로드 경로로 PHOTO로 올리고 발송 API에 `thumbnailKey`로 넘김. 서버는 영상일 때만 받아서 PHOTO로 검증,
응답엔 서명된 `thumbnailUrl`. 메시지 삭제 시 같이 지우고, 고아 파일 정리는 참조 중인 키로 취급. 스토리엔 아직 없음.

**설정**: `STORAGE_ENDPOINT/REGION/BUCKET/ACCESS_KEY_ID/SECRET_ACCESS_KEY/FORCE_PATH_STYLE`
(`.env.example` 참고). 없으면 업로드·첨부는 503(조용히 넘어가지 않음).

**검증**: 로컬 S3 에뮬레이터(moto_server — 이 원격 환경에선 MinIO 바이너리/도커를 못 받아서
대체)로 실서버 E2E: 업로드→발송→팬 조회 시 서명 URL로 받은 바이트가 원본과 동일, 폴링 간 URL 동일,
텍스트 파일을 jpeg로 속이면 400 + 저장소에서 삭제, 형식/용량 초과 400, 다른 용도·없는 키·옛
`mediaUrl` 필드 400, 다른 배우/소속사 스태프/팬의 업로드 요청 403, 스토리 생성·팬 조회, 소속사
모니터링 조회에도 서명 URL, 만료 스토리 정리 시 저장소 파일까지 삭제. 단위 테스트
`media.service.spec.ts`(6개).

**남은 것**
- 앱 화면(사진 고르기·녹음·영상 촬영 → `uploadMedia` → 발송)은 다음 작업 "스타 앱 화면"에서.
- 팬 미디어 재생·다운로드 UI.
- **고아 파일 정리**: 업로드만 하고 발송 안 한 파일은 남음 — DB에 참조 없는 1일 이상 된 객체를
  지우는 cron 필요(버킷 수명주기 규칙은 "첨부된 파일"과 구분 못 해서 부적합).
- **웹 업로드용 버킷 CORS**: Expo web에서 브라우저가 저장소로 직접 PUT하려면 버킷에 CORS
  허용 필요(R2 설정) — 운영 보류 목록에 추가. 네이티브 앱은 CORS 무관.
- 배우 프로필 사진·소속사 로고 업로드는 운영자 전용 `POST /admin/uploads`로 분리(2026-09-28, 아래 "운영자 배우·소속사·계정 관리").
- 게시판/CP방이 생기면 `UPLOAD_PURPOSES`에 추가.
- 대화기록 1년 보존: `MessageRetentionService`(2026-09-28) — 팬 답장만 대상이라 파일 삭제는 없음(팬은 텍스트만).

## 다국어(i18n) 기반 — 구현 완료 (2026-09-28)

**언어 목록**: `ko, th, en, ja, zh-Hans, zh-Hant` — 앱 `app/src/i18n/languages.ts`와 백엔드
`backend/src/common/i18n/locales.ts`를 같은 목록으로 유지할 것. 기본(폴백)은 `en`.

**앱** (`i18next` + `react-i18next` + `expo-localization`):
- 문구 원본은 `app/src/i18n/locales/ko.json`, 나머지 5개 파일에 같은 키(현재 78개). 새 화면은
  처음부터 `const { t } = useTranslation()` + 키로 작성. 키 누락은 영어로 표시됨.
- 기기 언어 감지는 `expo-localization`(젤리는 OTA 때문에 NativeModules를 직접 읽었지만, 토피는
  아직 스토어 빌드 전이고 웹도 지원해야 해서 공식 모듈 사용). 중국어는 `languageScriptCode`
  (Hant/Hans) 우선, 없으면 지역(TW/HK/MO → 번체, 그 외 → 간체).
- `LocalePreferenceProvider`: 기본은 기기 언어를 계속 따라가고, 마이페이지에서 직접 고르면
  고정(`toffee_locale_override`, 네이티브 SecureStore/웹 localStorage — `lib/preference-storage.ts`).
- `useSyncLocale`: 로그인 상태에서 언어가 정해지거나 바뀌면 `PATCH /auth/me/locale`.
- 날짜는 `toLocaleDateString(i18n.language)` — 태국어는 불기(2569년) 표기로 나옴(태국 현지
  관행이라 그대로 둠). 가격은 `price.perMonth`/`price.amount` 키(통화는 ฿ 고정).
- **의도적으로 한국어만 둔 것**: 운영자(ADMIN) 화면 4개(운영자 본인 전용), 약관/개인정보처리방침
  **본문**(변호사 검토 후 최종본을 언어별로 — 지금은 초안 안내 + "한국어만 제공" 안내만 다국어).
- 서버가 돌려주는 에러 메시지(`ApiError.message`)는 아직 한국어 — 화면에 그대로 뜨는 곳이
  있음(구독 실패 사유 등). 후속 작업.

**백엔드**:
- `User.locale String?`(마이그레이션 `20260928020000_add_user_locale`), `GET /auth/me`가
  `{ id, role, locale }` 반환(원래는 JWT의 `{id, role}`만), `PATCH /auth/me/locale`(`@IsIn`).
- 푸시: `PushService.sendToUser(userId, compose)` / `notifyActorStaff(actorId, compose)` —
  문구를 고정 문자열 대신 `compose({ locale, displayName })` 함수로 받아 **받는 사람별로** 조립.
  문구 사전은 `notifications/push-messages.ts`.
- 팬 새 메시지 푸시는 카톡처럼 제목 = 배우 대화방 이름, 본문 = 메시지 미리보기(60자). 본문이
  없는 미디어는 "사진을 보냈어요" 등 받는 사람 언어로.
- **버그 수정**: 원래 팬 푸시 본문에 `{{name}}`이 치환 안 된 채 그대로 나가고 있었음 —
  `listForFan`에서만 치환하고 푸시엔 원문을 넣었던 것. 이제 받는 팬 이름으로 치환(스태프
  모니터링 푸시는 원문 유지). `messages.service.spec.ts`로 회귀 테스트.

**번역 품질**: th/ja/zh-Hans/zh-Hant 문구는 전부 기계 작성(원어민 검수 전) — 운영 보류 목록에
검수 항목으로 올림.

**검증**: 로컬 Postgres 마이그레이션(드리프트 0) → 실서버에서 `PATCH /auth/me/locale` 정상/
잘못된 값 400 확인 → Expo web + Playwright로 브라우저 언어 th-TH/zh-TW/zh-CN/fr-FR 각각
태국어/번체/간체/영어(폴백)로 뜨는 것, 마이페이지에서 日本語 선택 시 즉시 전환 + 새로고침 후
유지 + 서버 `User.locale` 갱신 확인.

**남은 것**: DB 콘텐츠 다국어(`Actor` 이름·소개, `Agency` 이름 — 지금은 입력한 언어 그대로
표시), 서버 에러 메시지 다국어(에러 코드 방식 검토), 태국 사용자가 생년월일에 불기 연도(2548
등)를 입력하는 경우 처리.

## CI + Sentry — 구현 완료 (2026-09-28)

**CI** (`.github/workflows/ci.yml`) — 처음엔 모든 브랜치 push에 돌렸으나, 같은 날 사용자
GitHub Actions 무료 시간(개인 계정의 private 저장소 전체 합산 — 젤리의 EAS 빌드/백업/OTA와 같이
씀) 한도 문제로 **main 대상 PR/push + 수동 실행(workflow_dispatch)만**으로 축소, 문서만 바뀐
변경은 건너뜀. 작업 브랜치는 로컬 검사로 대체. (GitHub Organization으로 옮기면 무료 시간이
개인 계정과 별도로 잡힘 — `ops-infra-backlog.md` 참고.)
- `backend`: `npm ci` → `prisma generate/validate` → `tsc --noEmit` → `npm run lint`(oxlint)
  → `npm test`(vitest) → `npm run build`.
- `migrations`: Postgres 16 서비스 컨테이너에 `prisma migrate deploy` → `prisma migrate diff
  --from-config-datasource --to-schema prisma/schema.prisma --exit-code`(손으로 쓴 마이그레이션
  SQL이 스키마와 어긋나면 exit 2로 실패 — 일부러 필드를 추가해서 실패하는 것까지 확인) →
  `npm run db:seed`.
- `app`: `npm ci` → `expo-env.d.ts` 생성(gitignore 대상) → `tsc --noEmit` → `eslint src`.
- 배포(CD)·EAS 빌드·DB 백업 워크플로는 호스팅/스토어 설정이 정해진 뒤 젤리 것을 옮겨올 것.
- `.github/dependabot.yml` 같이 추가.

**Sentry 백엔드** (`@sentry/nestjs` 11):
- 백엔드가 ESM이라 젤리처럼 `main.ts` 첫 줄 import로는 초기화 순서가 보장 안 됨 →
  `src/instrument.ts`를 `node --import ./dist/instrument.js dist/main`(`npm run start:prod`)으로
  먼저 로드(Sentry 공식 ESM 방식). `nest start`(개발)로 띄우면 Sentry는 안 켜짐 — 의도된 것.
- `SentryModule.forRoot()` + `APP_FILTER: SentryGlobalFilter` — 처리 안 된 예외(5xx)만 전송,
  `HttpException`(4xx)은 제외.
- PII: v11부터 `sendDefaultPii`가 없어지고 `dataCollection`으로 바뀜 — `userInfo/cookies/
  urlQueryParams: false`, 요청 헤더는 `authorization/cookie/x-api-key` 제외, 응답 바디 미수집.
  2차로 `common/sentry/scrub-event.ts`의 `scrubEvent`(beforeSend)가 바디의 `idToken/
  accessToken/email/parentEmail/birthDate/signedTransaction/purchaseToken/fcmToken` 등을
  재귀적으로 가리고 쿼리스트링·쿠키 제거, `user`는 id만 남김. 단위 테스트
  (`scrub-event.spec.ts`) + 로컬 가짜 Sentry 서버로 실제 전송 확인: DB를 내려 500을 내자
  이벤트 1건(404는 0건)이 왔고 토큰/이메일/쿼리스트링 원문은 하나도 없었음.
- `.env.example`에 `SENTRY_DSN` 추가.

**Sentry 앱** (`@sentry/react-native` ~7.11 — Expo SDK 57 번들 버전, `expo install`이 이
세션 프록시에 막혀서 `bundledNativeModules.json` 기준으로 직접 설치):
- `_layout.tsx`에서 `Sentry.init({ dsn: EXPO_PUBLIC_SENTRY_DSN })` + `Sentry.wrap(RootLayout)`.
- `app.json` 플러그인 `@sentry/react-native/expo`(`organization: toffeechat`,
  `project: toffee-app` — 2026-10-01 토피 전용 Sentry 조직 생성(처음엔 젤리와 같은 개인 조직 `ddururiiiiiii`를 가정했음),
  서버는 같은 조직의 `toffee-backend` 프로젝트). 소스맵 업로드는 EAS 빌드 시 `SENTRY_AUTH_TOKEN`이 있어야 동작.
- 웹 번들(`expo export --platform web`) 정상 생성 확인. 네이티브 빌드는 이 환경에서 확인 불가.

## 소속사(`Agency`) + 소속 이력(`ActorAgencyHistory`) — 구현 완료 (2026-09-28)

마이그레이션 `20260928003000_add_agency_and_actor_agency_history`.

- **스키마**: `Agency { name @unique, logoUrl? }`, `Actor.agencyId?`, `User.agencyId?`
  (AGENCY_STAFF용), `ActorAgencyHistory { actorId, agencyId, startedAt, endedAt? }`
  (`endedAt IS NULL`인 행이 현재 소속). 배우↔스태프 다대다(`_ActorStaff`,
  `Actor.staff`/`User.staffOfActors`)는 **삭제** — 출시 전이라 데이터 이관 없이 드롭.
  FK: `Actor/User.agencyId`는 `SET NULL`, 이력의 `agencyId`는 `RESTRICT`(이력이 있는
  소속사는 못 지움 — 정산 근거 보존), 이력의 `actorId`는 `CASCADE`.
- **권한**: `common/authorization/actor-access.ts`의 `viewableActorsWhere(requester)`
  하나로 통일 — `selfUserId = 본인` OR (`role = AGENCY_STAFF` && `agencyId = 요청자
  agencyId`). `ensureCanViewActor`, `ActorsService.findMine` 둘 다 이걸 씀. 이력 테이블은
  권한 판단에 **쓰지 않음**(이적 후 이전 소속사 접근 차단이 의도된 동작).
  `AuthenticatedUser`에 `agencyId`를 넣지 않고 매번 DB에서 읽음 — 역할과 마찬가지로
  소속 변경이 재로그인 없이 바로 반영되게.
- **팬 공개 API**: `GET /agencies?q=`(이름, 로고, `actorCount`), `GET /agencies/:id`.
  `GET /actors`에 `agencyId` 필터 추가, `q`는 배우 `legalName` + 소속사 `name` 둘 다
  매칭. 배우 목록/상세 응답에 `agency { id, name, logoUrl } | null` 포함.
- **운영자 API** (`admin/admin-agencies.*`, `@Roles(ADMIN)`):
  `POST /admin/agencies`, `PATCH /admin/agencies/:id`(이름 중복은 409),
  `PATCH /admin/actors/:id/agency { agencyId | null }` — `Actor.agencyId` 변경 + 열린
  이력 행 `endedAt` 닫기 + 새 이력 행 생성을 **한 트랜잭션**으로(같은 소속사로 재지정은
  no-op), `GET /admin/actors/:id/agency-history`,
  `PATCH /admin/users/:id/agency { agencyId | null }` — `AGENCY_STAFF`가 아니면 400.
  `agencyId` 필드는 필수(`null`은 무소속으로 되돌리기, 필드 누락은 400).
  **`Actor.agencyId`를 직접 update하지 말 것** — 이력이 어긋남. 반드시
  `AdminAgenciesService.assignActor` 경유.
- **앱**: 배우 찾기 화면에 소속사 필터 칩(가로 스크롤) + 검색 placeholder를 "배우 또는
  소속사 이름"으로, 카드/상세에 소속사명 표시.
- **시드**: `(가상) 데모 엔터테인먼트`(두 배우 소속, `staff@toffee.demo`),
  `(가상) 이전 소속사`(`former-staff@toffee.demo`, 누가가 30일 전 이적해 나간 곳 —
  이 계정으로 누가 콘솔 접근 시 403 확인용).
- **검증**: 로컬 Postgres에 전체 마이그레이션 적용 → DB와 스키마 diff 없음 확인 → 시드 →
  실서버에 curl로 소속사 목록/필터/검색, 스태프·이전 소속사 스태프의 `/actors/mine`과
  `/actors/:id/stats` 403/200, 이적 후 권한이 새 소속사로 넘어가는지, 이력 행이 정확히
  닫히고 열리는지, null 해제/필드 누락/없는 소속사/이름 중복/비스태프 배정 에러를
  전부 확인. 앱은 Expo web + Playwright로 필터 칩·검색·상세 표시 확인.
- **남은 것**: 운영자 앱 화면(소속사 등록/배우 이적/직원 배정) 미구현. 정산용
  결제 원장(`Payment`: 결제 1건 = 1행, 결제 시점의 `agencyId` 스냅샷) 미구현 —
  지금 `Subscription`은 (팬, 배우)당 1행이고 갱신 시 `iapExpiresAt`만 덮어써서 결제
  건별 기록이 없음. 소속사명 다국어는 i18n 설계 때 같이.

## 채팅 미디어 업로드/재생/다운로드 + 인용 답장 — 현황 점검, 구현 전 (2026-09-28)

현재 코드 기준 점검 결과:

- `MessageMediaType`은 `TEXT/PHOTO/AUDIO/VIDEO` 다 있음. `SendBroadcastDto`는
  `mediaType` + `mediaUrl(@IsUrl)`만 받음 — **업로드 경로가 전혀 없음**(presigned URL,
  multer, 스토리지 공급자 모두 미정·미구현. `story-cleanup.service.ts`에도 "스토리지
  연동이 안 돼 있어 파일 삭제는 후속"이라고 남아 있음).
- 팬 답장(`SendReplyDto`)은 `body`만 — 텍스트 전용 요구사항은 이미 충족.
- 앱 채팅방(`app/chat/[actorId].tsx`)은 `PHOTO`만 `<Image>`로 렌더, `AUDIO`는 라벨
  텍스트만, `VIDEO`는 렌더 안 함. `expo-audio`/`expo-video`/`expo-file-system`/
  `expo-media-library`/`expo-image-picker` 전부 미설치.
- `Role.ACTOR` 전용 앱 화면이 없음(`_layout.tsx` 주석 — 지금은 팬 탭으로 빠짐). 즉
  배우가 앱에서 메시지를 보낼 UI 자체가 없음(소속사 콘솔은 발송 권한 제거로 읽기 전용).
- `Message`에 답장 대상 필드 없음, 배우→특정 팬 1:1 메시지 개념 없음(아티스트 메시지는
  `fanUserId` 없는 방송 1건), `listForFan`도 "방송 + 내 답장"만 합쳐서 내려줌.

구현 방향(초안, 제품 결정 후 확정):

1. **스토리지 + 업로드**: S3 호환 스토리지(R2/S3/Supabase 중 택1) presigned PUT →
   클라이언트 직접 업로드 → `mediaUrl`(또는 object key) 저장. MIME·용량 검증은 보안
   하드닝 체크리스트의 "업로드 파일 검증" 항목과 같이. 비공개 버킷 + 조회 시 서명 URL
   발급으로 해야 구독자만 접근 가능(공개 URL이면 링크 공유로 우회됨). 스토리 만료 파일
   삭제도 여기서 같이 해결.
2. **배우 앱 화면**: `ACTOR` 라우팅 + 채팅형 발송 화면(카메라/앨범/녹음 첨부) + 팬 답장
   목록에서 메시지 길게 눌러 "답장".
3. **팬 채팅방 렌더/다운로드**: 사진 전체화면 뷰어, `expo-audio` 재생 바, `expo-video`
   플레이어, `expo-file-system` 다운로드 → `expo-media-library`로 갤러리 저장(웹은
   `<a download>`). 저장 권한 요청 문구는 i18n과 같이.
4. **인용 답장** — 공개 범위 **전체 공개로 확정(2026-09-28)**, 1:1 수신자 필드는 불필요.
   팬 답장(`sendReply`)은 서버가 **그 시점 최신 ARTIST 메시지 id를 자동으로
   `replyToMessageId`에 넣음**(팬이 대상을 고르는 API 없음, 버블 방식) — 스타 화면은
   `GET replies?messageId=`처럼 스타 메시지별로 팬 답장을 묶어서 조회, 스타의 인용 답장만
   명시적 `replyToMessageId`(팬 메시지 id)를 받음. 팬 채팅방 응답에서는 팬 자신의 답장에
   `replyTo`를 굳이 렌더하지 않음.
   `Message.replyToMessageId String?`(self-relation, `onDelete: SetNull` — 원본이
   지워지면 "삭제된 메시지"로 표시) 추가, 응답에 인용 원문 요약(`replyTo { id, body 앞부분,
   mediaType, senderType, fanNickname }`) 포함. 인용된 팬 메시지가 신고 처리됐거나 작성자가
   정지/차단이면 `replyTo` 본문을 가려서 내려줄 것.
   **선행 작업 — `User.nickname`**: 지금 `displayName`은 소셜 로그인 이름
   (`auth.service.ts`에서 Google/Apple/LINE `name`, 네이버/카카오 `nickname`)이라 실명일
   수 있음. `nickname String?`(중복 허용, 금칙어 검사) 추가 + 온보딩에서 필수 입력,
   `{{name}}` 치환(`messages.service.ts`)과 `replyTo.fanNickname` 둘 다 닉네임 사용,
   소속사 답장 모아보기도 닉네임으로 교체(로드맵의 "팬 이름이 닉네임인지 실명인지"
   미확인 항목도 이걸로 해소).

## 관리자(ADMIN) 전용 UI — 아직 전혀 없음 (2026-09-18 확인)

사용자 질문으로 확인된 사실: `ADMIN` role은 모든 엔드포인트에 접근은 가능하지만
(`ensureCanViewActor`/`ensureIsActorSelf`가 ADMIN을 항상 통과시킴), **ADMIN 전용
화면이 웹/앱 어디에도 없음** — 이미 백엔드가 완성된 신고 처리(`reports` 모듈)조차
UI가 없어서 지금은 API를 직접 호출해야만 씀. 곧 만들 콘텐츠 모더레이션/회원 관리도
전부 ADMIN 전용 기능이라, 이 문제를 먼저 정리하지 않으면 계속 "백엔드만 있고 못 쓰는"
기능이 쌓임 — 다음 논의·구현 대상. 제품 관점 결정은 `docs/product/feature-decisions.md`
참고.

## 콘텐츠 모더레이션 / 회원 관리 / 운영자 UI — 구현 완료 (2026-09-18)

마이그레이션 `20260918044811_add_moderation_and_user_status`.

- `BannedWord`(term, language) 모델 + `backend/src/moderation/ModerationService
  .assertNoBannedWords(text)` — 전체 목록을 매번 조회해서 대소문자 무시 부분
  문자열 매치(언어 구분 없이 전체 대조). `messages.service.ts`의 `sendReply()`가
  저장 전에 호출, 걸리면 400으로 거부(마스킹 아님).
- `User.status`(`ACTIVE`/`SUSPENDED`/`BANNED`) + `suspendedUntil`/`bannedAt`.
  `JwtStrategy.validate()`에서 매 요청마다 체크: `BANNED`는 항상 거부,
  `SUSPENDED`는 `suspendedUntil`이 아직 안 지났을 때만 거부 — 기간이 지나면
  상태값을 안 건드려도 자동으로 다시 로그인 가능(별도 재활성화 불필요).
- 신규 `admin` 모듈: `GET/PATCH /admin/users`(목록+검색, `:id/suspend`
  `{ until }`, `:id/ban`, `:id/reactivate`) — 전부 `@Roles(ADMIN)`.
- 신규 `moderation` 모듈의 `BannedWordsController`: `GET/POST/DELETE
  /admin/banned-words` — 전부 `@Roles(ADMIN)`.
- `prisma/seed.ts`에 데모 금칙어 3개(언어별 테스트 문자열, 실제 욕설 아님) 추가.

## 일본어/중국어 답장 검열 — LLM 기반으로, 스펙 확정·구현 전 (2026-09-21)

제품 결정은 `docs/product/feature-decisions.md`의 "일본어/중국어 답장 검열 방식"
절 참고. 한국어/태국어/영어는 기존 `ModerationService.assertNoBannedWords()`
그대로 유지, **일본어/중국어만 LLM 판단으로 대체**하는 하이브리드 구조.

- **분기 방식**: `sendReply()`에서 팬의 언어(또는 답장 텍스트의 감지된 언어)가
  `ko`/`th`/`en`이면 기존 `assertNoBannedWords()`, `ja`/`zh`면 신규
  `ModerationService.assertNotInappropriateViaLlm(text)` 호출. 팬의 "언어"를
  어떻게 판정할지(가입 시 선택한 UI 언어 기준 vs 텍스트 자동 감지)는 구현 시 결정
  필요 — 번역 대상 언어 판정 로직과 통일하는 게 자연스러움.
- **LLM 호출**: 번역 엔진이 아직 미정이라(위 "메시지 번역" 절 참고) 이 판단도 같은
  엔진으로 갈지, 아니면 검열 전용으로 별도 엔진/모델을 쓸지는 번역 엔진 확정 시
  같이 정할 것. 프롬프트는 "이 텍스트가 욕설/음란한 표현을 포함하는가"를
  `true`/`false` 또는 구조화된 출력(`output_config.format`, Claude 기준)으로
  받는 짧은 분류 작업이라 저비용 모델(예: Claude Haiku 4.5)로 충분할 것으로 예상.
- **실패 처리**: LLM 호출이 실패(타임아웃/에러)했을 때 기본 동작을 "차단"과
  "통과" 중 무엇으로 할지 아직 미정 — 안전 우선이면 실패 시 차단(팬에게 재시도
  요청)이 맞아 보이나, 확정은 구현 시.
- 기존 `assertNoBannedWords()`는 변경 없음 — 완전히 별개의 신규 메서드로 추가.

**아직 시작 안 함**: 언어 판정 로직, LLM 호출 서비스, 실패 시 기본 동작 전부
미착수. 번역 엔진이 정해지면 같이 정리하는 게 효율적(같은 LLM API 클라이언트를
재사용할 가능성이 높음).

**앱 쪽 — 운영자 전용 화면 자체가 아예 없었음(신고 처리 기능도 UI 없이 방치돼
있었음)**. `app/src/app/admin/`에 신규:
- `admin/index.tsx` — 메뉴(신고 처리/금칙어 관리/회원 관리) + 로그아웃.
- `admin/reports.tsx` — 기존 `GET /reports/pending` + resolve/dismiss 연결.
- `admin/banned-words.tsx` — 목록 + 추가 폼(언어 선택 칩) + 삭제.
- `admin/users.tsx` — 검색 + 정지(1/3/7일 버튼)/영구차단/재활성화.
- `_layout.tsx`의 `AuthGate`: 로그인 후 분기를 `ADMIN → /admin`,
  `AGENCY_STAFF → /console`, 나머지 → 팬 탭으로 3분기.

**같이 발견해서 고친 회귀**: `console/[actorId].tsx`의 "발송" 탭이 여전히
`useSendBroadcast`(`POST .../broadcast`)를 호출하고 있었는데, 그 엔드포인트는
이전 커밋에서 이미 `AGENCY_STAFF`를 빼고 `ACTOR`/`ADMIN`만 허용하도록 바꿔서
소속사 계정으로는 403이 나는 상태였음. "발송" 탭을 지우고, 새로 만든
`GET .../messages/broadcasts` + `GET .../stories`를 합쳐 보여주는 읽기 전용
"모니터링" 탭으로 교체.

## 사업 운영 체크리스트 항목 — 구현 범위 확정 (2026-09-18)

제품 결정은 `docs/product/business-compliance-checklist.md` 참고. 4개 항목 전부
구현 범위에 포함하기로 함, 아래는 기술 작업 목록(아직 미착수):

- **IAP**: `backend/src/subscriptions/subscriptions.service.ts:20`에 이미
  "결제(IAP)는 계약 성사 후에 붙임 — 지금은 결제 없이 구독 레코드만 만드는 샌드박스
  플로우"라는 주석이 있어서, 애초에 IAP로 갈 계획이었던 것과 일치함. 실제 연동 시
  `react-native-iap`(또는 Expo의 IAP 모듈) + 백엔드 영수증 검증 엔드포인트 필요,
  구독 가격에 앱스토어 수수료(15~30%) 반영 필요.
- **약관/개인정보처리방침 화면**: 앱 `Profile` 메뉴에 "Terms & Privacy" 항목이 이미
  디자인 가이드(`docs/product/brand/DESIGN_GUIDE.md` 10절)에 있음 — 정적 페이지/화면과
  앱스토어 메타데이터 링크 추가 필요. 실제 법률 문구는 변호사 자문 후 채워 넣을 것
  (지금은 placeholder로 화면 뼈대만 만들 수 있음).
- **해외 정산 세무**: 코드 작업 아님, 내부 운영 프로세스 — 정산 배치 로직을 만들 때
  "원천징수분 차감" 여지를 미리 필드로 남겨두는 정도만 고려(예: `Subscription`이나
  향후 정산 모델에 세금 관련 필드).
- **연령/미성년자 정책**: 구현 방식(가입 시 생년월일 입력 후 자기신고 vs 별도 부모
  동의 플로우 등) 미정 — 다음 세션에서 구체화 필요.

## 브랜드 팔레트/폰트 구현 메모

- `app/src/constants/theme.ts`의 `Colors`가 Charcoal(`#0F1115`)/Lavender(`#7C8CFF`)/
  Periwinkle(`#DCE1FF`)/Cloud(`#F4F6FB`)/White로 교체됨.
- (2026-09-28 이후 대체됨 — 아래 "디자인 시스템" 절의 `fontFor` 참고) ~~`Fonts.sans`가 `NotoSansThai_400Regular`를 가리키고
  Regular(400)만 로드~~.
- `Actor.verified Boolean @default(false)` 필드 추가됨(마이그레이션
  `20260918035538_add_actor_verified`). 배지 UI 자체(채팅 헤더, 프로필 화면)는 아직 안 붙임.

## IAP(인앱결제) 검증 — 스캐폴딩 완료, 실 연동 전 (2026-09-18)

`Subscription`에 `iapPlatform`/`iapTransactionId`(unique)/`iapExpiresAt` 추가
(마이그레이션 `20260918070818_add_iap_fields`). `POST /actors/:actorId/verify-purchase`
신규 — 기존 `POST /actors/:actorId/subscribe`(샌드박스, 결제 없음)는 그대로 두고 병행.

- `backend/src/subscriptions/iap-verification.service.ts`:
  - **Apple**: `@apple/app-store-server-library`의 `SignedDataVerifier`로 로컬 검증.
    StoreKit2가 클라이언트에 주는 건 옛날 base64 영수증이 아니라 **서명된 JWS
    트랜잭션**이라, Apple 서버의 `verifyReceipt`(레거시, deprecated)를 호출하는 방식이
    아니라 Apple 루트 인증서(`AppleRootCA-G3.cer`, 최초 호출 시 받아서 프로세스
    메모리에 캐싱)로 서명을 직접 검증하고 페이로드(`originalTransactionId`,
    `expiresDate`)를 디코딩함.
  - **Google**: Play Developer API `purchases.subscriptions.get`을
    `google-auth-library`(이미 Google 로그인용으로 있던 의존성)의 서비스 계정
    액세스 토큰으로 직접 호출 — `googleapis` 패키지 전체를 새로 넣지 않음.
  - 둘 다 필요한 환경변수(`APPLE_BUNDLE_ID`, `APPLE_IAP_ENVIRONMENT`,
    `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`)가 없으면
    `getOrThrow`로 바로 에러 — FCM처럼 조용히 비활성화되지 않음(결제 검증은 절대
    묵시적으로 통과시키면 안 되는 영역이라 의도적으로 이렇게 함).
- 앱: `app/src/hooks/use-purchase.ts`의 `usePurchaseSubscription(actorId)` —
  `expo-iap`의 `useIAP()`로 구매 요청 후 `verify-purchase`에 결과를 넘김.
  **`react-native-iap`가 아니라 `expo-iap`를 씀** — `react-native-iap`(v14+, Nitro
  Modules 기반)는 README에 "Expo Go/Expo Dev Client 미지원, Expo 프로젝트는
  `expo-iap` 쓸 것"이라고 명시돼 있음(처음에 `react-native-iap`를 설치했다가 이
  사실을 확인하고 되돌림 — 같은 실수 반복하지 않도록 기록).
- `app.json` `plugins`에 `"expo-iap"` 추가(별도 옵션 불필요, 기본 StoreKit2 지원).

**아직 실제로 못 하는 것**: 앱스토어 상품(구독) 자체가 등록 안 돼 있어서 이 플로우
전체가 테스트 불가능. 필요한 것: (1) 정식 Bundle ID/패키지명으로 앱스토어/플레이
개발자 계정에 앱 등록, (2) 구독 상품 ID를 `subscriptionSkuForActor()`
(`toffee_sub_{actorId}`) 규칙대로 등록, (3) 위 4개 환경변수 채우기, (4) 실제 EAS
빌드로 기기 테스트(Expo Go/Dev Client에서 결제 자체가 안 됨). 이것들이 끝나기
전까지는 계속 `subscribe`(샌드박스) 플로우를 씀 — `actor/[id].tsx`의 구독 버튼도
아직 `usePurchaseSubscription`으로 안 바꿨음(스토어 준비된 뒤에 교체).

## 법정대리인(부모) 동의 + 약관/개인정보처리방침 화면 — 구현 완료 (2026-09-18)

Bubble 실제 약관("만 14세 미만은 가입 전 법정대리인 동의 필요")을 참고해서 결정 —
14세 미만을 막지 않고 부모 동의 플로우를 구축(마이그레이션
`20260918072541_add_parental_consent`).

- `User.birthDate`/`parentalConsentStatus`(`NOT_REQUIRED`/`PENDING`/`APPROVED`)/
  `parentEmail` + `ParentalConsent`(token, expiresAt, confirmedAt) 모델.
- `PATCH /me/birth-date` — 나이 계산 후 14세 미만이면 `PENDING`으로 전환.
- `POST /me/parental-consent` — 부모 이메일로 확인 링크 발송(`ParentalConsent` upsert).
- `GET /parental-consent/confirm`(`@Public()`) — 부모가 앱 로그인 없이 브라우저에서
  여는 링크, 성공 시 `APPROVED`로 전환.
- `SubscriptionsService.ensureCanSubscribe()` — `PENDING`이면 `subscribe`/
  `verifyPurchase` 둘 다 차단.
- 신규 `EmailService`(Resend REST API 직접 호출) — `RESEND_API_KEY`/
  `EMAIL_FROM_ADDRESS`/`API_PUBLIC_URL` 필요, IAP처럼 미설정 시 조용히 무시하지 않고
  에러(미성년자 보호 장치라 묵시적 우회 방지).
- 앱: `app/src/app/onboarding/{birth-date,parental-consent}.tsx` + `hooks/use-onboarding.ts`.
  `_layout.tsx`의 `AuthGate`가 로그인 직후 `GET /me/onboarding-status`를 확인해서
  생년월일 미입력/`PENDING`이면 온보딩 화면으로 강제 이동.
- 약관/개인정보처리방침: `app/src/app/{terms,privacy}.tsx` — 이번 세션 결정 사항
  (구독 전용, 비대칭 메시징, 스토리 만료, 모더레이션, 미성년자 정책 등)을 반영한
  초안. 화면 상단에 "초안, 출시 전 변호사 검토 필요" 배너 고정 표시. Profile 탭에서
  링크 연결.

**아직 안 한 것**: 실제 소셜 로그인 UI(`login.tsx`는 여전히 dev-login만) 자체가
없어서, `agreedToTerms` 체크박스가 실제 화면에 붙어있지 않음 — 소셜 로그인 UI를
만들 때 이 두 화면 링크를 체크박스와 함께 넣어야 함. 동의 시각/버전을 기록하는
필드도 없음(지금은 API 파라미터로만 검증하고 저장은 안 함).

## CP(페어링) 채팅방 — 스펙 확정, 구현 전 (2026-09-21)

제품 결정은 `docs/product/feature-decisions.md`의 "CP(페어링) 채팅방" 절 참고. 여기는
그걸 구현할 때의 기술적 방향.

- **스키마**: 기존 `Actor`/`Message`/`Subscription`/`Story` 테이블은 건드리지 않는다.
  `GlCp`(지금은 할인 계산용 페어링 메타데이터일 뿐)를 실제 채팅방으로 확장 —
  구체적으로는 `GlCp`에 딸린 신규 모델 두 개를 추가한다:
  - `CpSubscription` — `Subscription`과 같은 패턴(`userId`, `glCpId`,
    `startedAt`/`cancelledAt`, `iapPlatform`/`iapTransactionId`/`iapExpiresAt`).
    `@@unique([userId, glCpId])`.
  - `CpMessage` — `Message`와 같은 패턴이되 `actorId` 대신 `glCpId` +
    `senderActorId`(`GlCp.actorOneId`/`actorTwoId` 중 하나, 어느 배우가 보냈는지
    표시용) + `fanUserId`(nullable, 배우 발송이면 null, 팬 답장이면 그 팬).
    `mediaType`/`body`/`mediaUrl`/`createdAt`은 `Message`와 동일.
  - `{{name}}` 치환은 기존 브로드캐스트 조회 로직을 그대로 재사용(조회 시점에 요청한
    팬의 `displayName`으로 치환).
- **금칙어 필터**: `ModerationService.assertNoBannedWords()`를 CP방 답장 저장 전에도
  그대로 호출(로직 재사용, 신규 언어/목록 불필요).
- **IAP 상품**: 배우 개별 구독 SKU(`toffee_sub_{actorId}`) 패턴을 따라 CP방용
  `toffee_cp_{glCpId}`, 번들용 `toffee_bundle_{glCpId}` 3~4개 SKU를 스토어에 별도
  등록. 번들 구매 검증 시 서버가 `Subscription`(actorOne) + `Subscription`(actorTwo)
  + `CpSubscription`(glCp) 세 레코드를 한 트랜잭션으로 생성.
- **권한**: `ensureCanViewActor`처럼 CP방 전용 `ensureCanViewCpRoom(prisma, userId,
  glCpId)` 헬퍼가 필요 — 스태프는 자기 배우가 `actorOneId`/`actorTwoId` 중 하나로
  걸린 `GlCp`만 조회 가능(상대 배우 소속사에는 노출 안 함). 배우 본인은
  `ensureIsActorSelf`를 `actorOneId`/`actorTwoId` 양쪽에 대해 OR로 체크하는 식으로
  확장.
- **미정 — 구현 시 정할 것**: 팬 신고(`Report`) 기능을 `CpMessage`에도 붙일지, 붙인다면
  `Report.messageId`(현재 `Message`만 참조)를 어떻게 확장할지(nullable +
  `cpMessageId` 컬럼 추가하는 폴리모픽 방식이 가장 단순해 보임 — 확정 아님). 이번
  스펙 논의에는 포함 안 됨.
- 이번 범위에서 CP방 전용 스토리(24시간 소멸 콘텐츠)는 만들지 않음 — 배우 개인
  스토리 기능만 유지.

**아직 시작 안 함**: 위 스펙은 확정됐지만 마이그레이션/서비스/컨트롤러/앱 화면 전부
미착수. 사용자 확인 후 다음 세션(또는 이어지는 작업)에서 구현.

## 아티스트 게시글(영구 게시판) — 스펙 확정, 구현 전 (2026-09-21)

제품 결정은 `docs/product/feature-decisions.md`의 "아티스트 게시글" 절 참고.

- **스키마(안)**: `Story`와 비슷하지만 `expiresAt`이 없는 `ActorPost`(actorId,
  mediaType, body, mediaUrl, createdAt) + `PostComment`(postId, fanUserId,
  parentCommentId nullable, body, createdAt). `parentCommentId`가 가리키는 댓글이
  또 `parentCommentId`를 갖지 않도록(대댓글 1단계 제한) **서비스 레이어에서 검증**
  (부모 댓글의 `parentCommentId`가 이미 not-null이면 400) — DB 제약으로 강제하지
  않음(Prisma self-relation depth 제약은 표현이 번거로움).
- **신고 폴리모피즘 — CP방과 같은 미정 사항**: 지금 `Report.messageId`는 `Message`만
  가리킨다. CP방 스펙(`CpMessage`)에 이어 이번 게시판(`PostComment`)까지 생기면서
  "신고 가능한 대상"이 3종류(`Message`/`CpMessage`/`PostComment`)로 늘어난다. 구현
  시점에 한 번에 정리할 것 — 유력한 방향은 `Report`를 `messageId`/`cpMessageId`/
  `postCommentId` 전부 nullable로 두고 정확히 하나만 채우는 폴리모픽 구조. 확정
  아님, CP방 절의 미정 사항과 같이 묶어서 다음 구현 세션에서 결정.
- **댓글 필터**: 저장 전 `ModerationService.assertNoBannedWords()` 재사용(기존 로직
  그대로).
- **삭제 권한**: `PostComment` 삭제는 `ensureIsActorSelf(postId의 actorId)`를 통과한
  배우 본인 또는 ADMIN만 가능 — 신고(`Report`) 큐를 거치지 않는 별도 엔드포인트로 둔다
  (예: `DELETE actors/:actorId/posts/:postId/comments/:commentId`).
- **소속사 모니터링**: 기존 `GET actors/:actorId/messages/broadcasts` +
  `GET actors/:actorId/stories`를 합쳐 보여주는 앱의 "모니터링" 탭에 게시글도 같은
  방식으로 추가(신규 권한 로직 불필요, `ensureCanViewActor` 재사용).
- 프로필 화면(앱)에 구독자 전용 게시판 섹션 추가 필요 — `actor/[id].tsx`에 구독자
  여부에 따라 조건부 렌더링.

**아직 시작 안 함**: 마이그레이션/서비스/컨트롤러/앱 화면 전부 미착수.

## 대화기록 보존 기간 — 스펙 확정, 구현 전 (2026-09-21)

제품 결정은 `docs/product/feature-decisions.md`의 "대화기록 보존 기간" 절 참고.

- **삭제 대상**: `senderType === FAN`인 `Message`/`CpMessage` 행, 그리고
  `PostComment` 행. `senderType === ARTIST`인 브로드캐스트와 `ActorPost`는
  삭제 대상에서 제외.
- **삭제 조건**: 해당 팬의 `Subscription`(또는 `CpSubscription`)의
  `cancelledAt`이 `not null`이고 `now() - cancelledAt > 1년`인 경우. `Subscription`은
  `@@unique([userId, actorId])`라 재구독 시 기존 행의 `cancelledAt`을 다시 `null`로
  되돌리는 구조 — `subscriptions.service.ts`의 `subscribe()` 로직으로 **확인 완료**
  (재구독 시 새 행을 만들지 않고 기존 행을 `update`하면서 `cancelledAt: null`로
  리셋함, 2026-09-21 코드 확인). 따라서 **재구독하면 조건에 안 걸려서 자동으로
  보존됨** — 별도 "복구" 로직 불필요.
- **PostComment 기준**: 댓글 작성자(`fanUserId`)의 **해당 게시물 작성자(배우)에 대한
  구독**이 위 조건을 만족하면 삭제. CP방 댓글 개념은 없음(게시글은 배우 개인 프로필
  기능이라 CP방과는 무관).
- **cron**: `StoryCleanupService`(매시간 `EVERY_HOUR`)와 별개로 신규
  `RetentionCleanupService`를 만들어 하루 1번(`CronExpression.EVERY_DAY_AT_MIDNIGHT`
  등, 시간대는 태국/한국 새벽 트래픽이 적은 시간대로 결정 필요) 실행 — 삭제 대상이
  많아질 수 있어 스토리 정리보다 빈도를 낮게 잡음.
- **미디어 파일**: 텍스트 행과 동시에 삭제하되, 스토리 정리 때와 마찬가지로 **실제
  파일 스토리지 연동 전까지는 DB 행만 지우고 `mediaUrl`이 가리키는 파일 자체는 못
  지운다** — 스토리지 프로바이더 연동 후 같이 처리할 것(기존 스토리 정리 미해결
  항목과 동일 선상).
- **이용약관 반영 필요**: `app/src/app/terms.tsx` 초안에 이 보존 기간(1년) 조항이
  아직 없음 — 다음에 법률 문구 다듬을 때 같이 추가.

**아직 시작 안 함**: 마이그레이션(불필요, 신규 컬럼 없음)은 없지만 서비스/cron
자체가 미착수.

## 메시지 번역 — LLM 기반으로 방향 전환, 구체적 서비스는 미정 (2026-09-21)

제품 결정은 `docs/product/feature-decisions.md`의 "출시 국가·다국어 범위" 절 참고.
출시 언어는 태국어(`th`)/한국어(`ko`)/영어(`en`)/일본어(`ja`)/중국어(`zh`, 해외
화교권 대상 — 중국 본토 서비스는 범위 밖) 5개로 확정(2026-09-21, 3개 → 5개로 확장).

**번역 엔진 방향이 Google Cloud Translation(전통적 기계번역)에서 LLM 기반으로
바뀜(2026-09-21, 같은 날)** — 이유는 제품 문서 참고(태국어 등 저자원 언어의
대화체 번역 품질 문제, 캐싱 구조 덕분에 파일럿 규모에서 LLM 비용이 절대금액으로
미미함). **어느 LLM(Claude/GPT/Gemini)을 쓸지는 아직 미정** — 실제 팬-배우 DM
스타일 샘플 문장으로 비교 테스트한 뒤 결정하기로 함. 아래는 그 전에 정리해둔
설계 방향(엔진이 확정되면 이 절을 갱신할 것):

- **연동 방식**: 엔진이 무엇이든 백엔드에는 `translate(text, targetLanguageCode)`
  하나만 노출하는 얇은 래퍼로 감쌀 것 — 나중에 엔진을 교체해도 호출부(메시지/
  CP방/게시글 번역 요청 로직)를 안 건드리게. Claude API를 쓰게 되면 공식
  Anthropic SDK(`@anthropic-ai/sdk`)를 쓸 것(REST 직접 호출 금지 — SDK가 있는데
  fetch로 우회하지 않는다는 이 저장소 컨벤션과 별개로, Claude API 자체가 SDK 사용을
  기본으로 요구함). Google Cloud Translation으로 갈 경우에만 기존 계획대로 REST
  직접 호출(`EmailService`처럼) 검토.
- **신규 서비스**: `backend/src/translation/translation.service.ts` (가칭) —
  `translate(text, targetLanguageCode)` 하나만 노출. IAP/이메일과 마찬가지로 API
  키/서비스 계정 미설정 시 **조용히 무시하지 않고 에러** — 번역은 안전 게이트는
  아니지만, 미설정 상태로 조용히 원문만 내려주면 "번역 버튼을 눌렀는데 그대로"인
  버그처럼 보이므로 명시적 에러가 더 안전.
- **프롬프트(LLM으로 확정될 경우)**: 팬서비스 대화체 톤 유지 지시를 시스템
  프롬프트에 넣을 것 — 딱딱한 직역이 아니라 원문의 다정한 어조를 살리는 게 이번
  엔진 전환의 핵심 이유이므로, 프롬프트 설계 없이 그냥 "번역해줘"만 넣으면 전환한
  의미가 없음.
- **캐싱 흐름 변경 없음**: 기존 `MessageTranslation`(`messageId`+`languageCode` unique)
  스키마 그대로 사용 — 팬이 번역을 요청하면 캐시 조회 → 없으면 `translate()` 호출 후
  upsert. 자동 전체 번역은 하지 않음(비용 절감, 기존 설계 의도 유지).
- **CP방/게시글에도 번역 필요**: `CpMessage`/`ActorPost`/`PostComment`에도 같은 번역
  캐싱이 필요해짐 — `MessageTranslation`처럼 각각 전용 캐시 테이블을 또 만들지,
  아니면 하나의 폴리모픽 번역 캐시 테이블로 통합할지는 미정(CP방/게시글 스펙에서
  이미 남겨둔 `Report` 폴리모피즘 이슈와 같이, 구현 시점에 한 번에 정리할 것).
- **환경변수**: 엔진 확정 후 정할 것 — Claude API면 `ANTHROPIC_API_KEY`, Google Cloud
  Translation이면 `GOOGLE_TRANSLATE_API_KEY`(또는 서비스 계정 JSON) 식. 아직 미추가.

**아직 시작 안 함**: 번역 엔진 자체가 미확정이라 서비스/컨트롤러/환경변수 전부
착수 전. 엔진 비교 테스트(실제 팬-배우 DM 스타일 샘플 문장으로 Claude/GPT/Gemini
번역 품질 비교)부터 먼저 해야 함. 앱 쪽 "번역 보기" 버튼 UI도 아직 없음(현재 채팅
화면에 번역 트리거 자체가 없음 — 확인 필요).

## 데이터 백업/보안 정책 + 보안 하드닝 체크리스트 (2026-09-21, 구현 전)

17개 질문 중 개발 관련 1번(백업/보안)·6번(보안 하드닝)에 대한 답. 대화기록
**보존 기간**(1년) 정책은 별도로 위 "대화기록 보존 기간" 절에 이미 정리돼 있고,
여기는 그것과 별개인 백업/보안 전반.

### 백업

- **DB 백업**: 아직 구현 안 함(CI/CD 미착수와 같은 맥락). 관리형 Postgres(Supabase/
  Neon/Railway 등, 호스팅 미정)를 쓰면 대부분 일 단위 자동 백업을 기본 제공하니,
  호스팅을 정할 때 "자동 백업 포함 여부"를 선택 기준에 넣을 것.
- **권장 보존 기간**: 일 단위 백업 30일 + 주 단위 백업 90일 정도가 이 규모 서비스의
  일반적 기준 — 확정 아니고 호스팅 정할 때 같이 정할 것.
- **복구 훈련**: 최소 분기 1회, 백업에서 실제로 복구가 되는지 테스트 환경에 복원해보는
  절차를 만들 것(지금은 계획만 있고 실행 이력 없음).

### 보안 하드닝 체크리스트

- [x] `ValidationPipe`(`whitelist`/`forbidNonWhitelisted`/`transform`) — 이미 적용됨
  (`backend/src/main.ts`).
- [x] ID 필드는 `@IsUUID()` 대신 `@IsString()+@IsNotEmpty()` — 이미 컨벤션으로 적용 중.
- [x] JWT는 매 요청마다 DB에서 유저 상태 재조회(정지/차단 즉시 반영) — 이미 구현됨.
- [x] **로그인/인증 엔드포인트 rate limiting** — (2026-09-28 재정정) 전역 `ThrottlerGuard`
  (IP당 분당 60회)에 더해, 소셜 로그인 5개 엔드포인트엔 이미 `@Throttle(LOGIN_THROTTLE)`(분당
  5회)가 걸려 있었음(`auth.controller.ts`). 같은 날 앞서 "로그인 전용 제한은 없음"이라고 적은
  것도 틀렸던 것 — 확인 없이 체크리스트 문구만 보고 적었음.
- [x] **의존성 취약점 스캔** — `.github/dependabot.yml`(backend/app npm 주 1회,
  Actions 월 1회, Expo SDK 묶인 패키지 메이저는 제외) (2026-09-28). GitHub 저장소 설정에서
  "Dependabot alerts/security updates"가 켜져 있는지는 사용자가 확인 필요.
- [ ] **관리자(ADMIN) 계정 추가 보호** — 지금은 일반 로그인과 동일한 인증 수준.
  민감한 권한(회원 정지/차단, 금칙어 관리)을 고려하면 2단계 인증(TOTP 등) 도입을
  검토할 것.
- [x] **업로드 파일 검증** — 선언 형식·용량 검사 + 첨부 시 실제 파일 내용(매직 넘버) 검사,
  배우·용도별 경로 강제(2026-09-28, "파일 업로드" 절).
- [ ] **CORS 허용 목록** — 지금 개발 단계 설정이 프로덕션 기준으로 좁혀졌는지 재점검
  필요.
- [x] **민감정보 로깅 방지 (Sentry 쪽)** — `dataCollection` 제한 + `scrubEvent`
  (2026-09-28). 단 Nest 기본 로거가 콘솔에 찍는 에러 스택(Prisma 에러 메시지 등)은 호스팅
  로그에 그대로 남음 — 호스팅 정할 때 로그 보존 기간/접근 권한 같이 정할 것.
- [x] **Sentry(에러 모니터링)** — 백엔드+앱 연동 완료(2026-09-28), DSN만 넣으면 동작.

### 개인정보/규제 메모

- 태국 팬 개인정보는 태국 PDPA, 글로벌 팬까지 고려하면 GDPR 유사 조항도 검토
  대상(이미 `business-compliance-checklist.md` 2번 항목에 있음).
- 데이터 유출 시 통지 기한(PDPA/PIPA 공통으로 대략 72시간 내 통지 개념이 있음)에
  맞는 대응 절차(runbook)를 문서화해둘 것 — 지금은 없음.

## 알려진 인프라 이슈

- ~~`backend`의 `npm ci`가 `@nestjs/config@^4.0.4`(peer: `@nestjs/common@^10||^11`)와
  루트 `@nestjs/common@^12.0.1` 버전 충돌로 실패함 — `--legacy-peer-deps`로 우회 설치
  중.~~ **해결 (2026-09-28)**: `@nestjs/config` 4→12, `@nestjs/jwt` 11→12,
  `@nestjs/passport` 11→12, `@nestjs/throttler` 6.5→6.7(전부 Nest 12 peer 지원 버전)로
  올리고 lockfile을 `--legacy-peer-deps` 없이 다시 생성 — 이제 그냥 `npm ci`로 설치됨
  (CI도 이걸로 돎). 업그레이드 후 로그인(JWT 발급/검증), 401 가드, 스로틀링 실서버 확인.

## 서버 오류 문구 다국어 (2026-09-28)

- 예외는 `throw new XxxException(appError('CODE', params?))`(`common/i18n/app-error.ts`)로 던진다. 문구는
  `common/i18n/error-messages.ts`의 `ERROR_MESSAGES`에 코드별 6개 언어(`satisfies Record<SupportedLocale, …>`라
  하나라도 빠지면 타입 오류). 예외 객체의 `message`는 한국어(로그·단위 테스트용).
- `LocalizedExceptionFilter`(`common/filters/`, `SentryGlobalFilter` 확장, APP_FILTER로 등록)가 응답을
  `{ statusCode, code, message, details? }`로 통일하고 `Accept-Language`로 번역. 앱 `apiClient`가 `i18n.language`를
  이 헤더로 보냄(`ApiError.code`로 받음 — 분기는 문구가 아니라 코드로).
  - 코드 없는 HttpException(프레임워크 기본: 401, 404 라우트 없음, 429 스로틀 등)은 상태 코드별 기본 문구, 원문은
    4xx면 `details`에.
  - ValidationPipe(메시지 배열)는 `VALIDATION_FAILED` + `details`에 원문.
  - 처리 안 된 예외는 필터가 직접 Sentry `captureException` + 로그 후 `INTERNAL`(원문은 응답에 안 넣음) — 500을
    HttpException으로 바꿔 부모 필터에 넘기면 SDK가 "예상된 오류"로 보고 건너뛰기 때문.
- 날짜 파라미터(정지 해제 시각, 닉네임 변경 가능일)는 ISO로 넘기고 번역 때 받는 사람 언어·태국 시간으로 포맷.
- 파일 업로드 "다른 용도로 올린 파일" 문구 3종은 `UPLOAD_WRONG_PLACE` 하나로(`MediaService.verifyAt` 인자 제거).
- 예외: 부모 동의 링크 페이지(`GET /parental-consent/confirm`)는 브라우저 HTML이라 이 필터와 무관하고 아직 한국어만.

## 인용 답장 알림 (2026-09-28)

- `sendBroadcast`: 인용 요약(`toQuote`)이 가려지지 않았고 인용된 팬이 알림 대상 구독자(해지 X, `notificationsMuted`
  X)면, 일반 발송 목록에서 빼고 `sendToUser`로 `quotedReplyTitle` 알림 한 건(data `type: 'QUOTED_REPLY'`).
- 앱: 알림 열기 시 팬은 `/chat/[actorId]?focus=<messageId>` — 채팅방이 그 메시지로 `scrollToIndex` 후 2.5초 테두리
  강조. 사진 로딩 등으로 목록 높이가 바뀌며 맨 아래로 내려가는 걸 막으려고 1.5초 동안은 focus에 고정.

## 스타 화면 팬 답장 줄 + 답장 채팅 화면 (2026-09-28)

- `GET /actors/:id/messages/broadcasts`(스튜디오·소속사 모니터링 공용): 삭제 안 된 최근 스타 메시지 10개
  (`REPLY_PREVIEW_MESSAGES`)에만 `recentReplies`(`{ id, nickname, body(80자), createdAt }[]`, 오래된 것 → 최신, 최대
  20개 `REPLY_PREVIEW_PER_MESSAGE`). 답장이 없으면 `[]`(앱이 "기다리는 중" 줄), 그 밖의 메시지는 필드 없음(숫자만).
- 조회는 답장이 있는 메시지마다 `findMany({ where: { replyToMessageId }, take })`를 병렬로 — `include`의 중첩 `take`는
  Prisma 기본 전략(query)에서 전체 답장을 읽은 뒤 메모리에서 자를 수 있어서. `@@index([replyToMessageId])` 사용.
  필터: 차단(`notBlockedIn`) + `fanUser.status ACTIVE`·`deletedAt null` + `reports none RESOLVED` + `deletedAt null`.
  `replyCount`는 기존대로 차단만 뺀 숫자라 미리보기 개수와 다를 수 있음(의도).
- `GET .../messages/replies?messageId&limit&before`: `limit`(1~200)·`before`(답장 id) 주면 Prisma cursor 페이지네이션,
  `orderBy [createdAt desc, id desc]`(같은 시각에도 순서 고정). 안 주면 전부(콘솔 기존 동작).
- 앱 `components/reply-ticker.tsx`: 보여주는 답장을 **id로** 기억하고 2.5초마다 다음 id로(끝이면 처음) — 새 답장이
  붙어도 건너뛰지 않음. `Animated` 슬라이드(웹은 JS 드라이버), reduce motion이면 애니메이션 없이.
- 앱 `studio/[actorId]/replies/[messageId].tsx`: `useInfiniteQuery`(100개씩, 3초 폴링 — 불러온 페이지 전부 다시 받음,
  id로 중복 제거) + `inverted` FlatList(첫 항목 = 최신 = 맨 아래). `maintainVisibleContentPosition
  { minIndexForVisible: 0, autoscrollToTopThreshold: 80 }`로 맨 아래면 따라가고 위면 자리 유지, 스크롤 위치로
  "새 답장 N개 ↓"(위로 올린 순간의 최신 id 이후 개수). `FanReplyActions`에 `onQuote`(스타 화면에서만 ⋯에 답장하기).
- 확인: 로컬 Postgres + 시드 + 웹(Playwright)으로 답장 줄 순서, 채팅 화면 방향, 새 답장 버튼, 맨 아래 따라가기,
  ⋯ 메뉴까지 실제 화면으로 확인. 인라인 확인 중 답장 화면 상단 스타 메시지에 `{{name}}`이 그대로 보이던 것도 수정
  (`showNameToken`).

## 부모 동의 메일·페이지 다국어, 두 단계 동의 (2026-09-28)

- `parental-consent/consent-texts.ts`: 6개 언어 문구 + 메일 HTML(`consentEmail`) + 페이지 HTML(`consentPage`). 메일은 자녀
  언어(`childLocale`: User.locale → countryCode → en) + 영어.
- `GET /parental-consent/confirm?token&lang`: 상태만 보여줌(`consentPageState`: ask/done/invalid) — 동의 처리 X. 언어는
  `lang` → `matchAcceptLanguage`(지원 언어 아니면 null) → 자녀 언어 → en. `Cache-Control: no-store`, `Referrer-Policy:
  no-referrer`(URL에 토큰).
- `POST /parental-consent/confirm`(form: token, lang): 실제 동의. 이미 동의했으면 시각을 덮어쓰지 않음.
- 이유: 예전엔 GET 자체가 동의 처리라 Gmail/Outlook 링크 보안 검사(미리 열기)만으로 부모가 누르지 않아도 동의될 수 있었음.

## 2026-09-28 점검 후 서버 보안 수정

- `SandboxSubscribeGuard`: 결제 없는 `POST /actors/:id/subscribe`는 `ENABLE_SANDBOX_SUBSCRIBE=true`일 때만(기본 404).
  예전엔 항상 열려 있어 운영에서도 API로 무료 구독 가능했음.
- 소셜 로그인 계정 합치기: `ExternalIdentity.emailVerified`(구글 `email_verified`, 애플 `email_verified`, 카카오
  `is_email_valid && is_email_verified`, 네이버·라인은 보증 없음 → false). 확인된 이메일만 기존 계정 합치기·`User.email` 저장.
- `ensureCanSubscribe`: 약관 버전·생년월일 필수(`ONBOARDING_REQUIRED`) + 부모 동의 대기 차단 — 앱 온보딩을 API로 우회 못 하게.
- `PushService.sendToUsers`: 탈퇴·영구차단·정지(기간 중) 계정 기기 제외.
- 신고 승인(RESOLVED)된 팬 답장은 `listReplies`·`replyCount`에서 제외(스타·소속사 화면에서 가림).
- 네이버·카카오 토큰 오류도 `SOCIAL_TOKEN_INVALID`(번역)로.

## 디자인 시스템 (2026-09-28)

- 토큰(`constants/theme.ts`): 공식 5색 + `textTertiary`·`border`(중립)·`primary`/`onPrimary`(Charcoal CTA), `Radius`.
  글꼴은 굵기별 파일(400/500/600/700)로(`fontFor(weight, language)`) — 안드로이드는 커스텀 글꼴에 fontWeight가 안 먹어서.
  2026-09-29부터: 네이티브는 앱 언어로 한 가족을 고름 — `th` → Noto Sans Thai(`ThaiFontFamily`), `ja`/`zh-*` → 시스템 글꼴 +
  fontWeight, 그 외(ko·en) → Pretendard(`FontFamily`, `app/assets/fonts/Pretendard-*.otf`, 라이선스 `Pretendard-LICENSE.txt`).
  웹은 `Pretendard_X, NotoSansThai_X, 시스템` 글꼴 목록으로 글자마다 섞음. 로드는 `_layout.tsx`의 `useFonts`. `ThemedText` 타입: display 28 · title 22 ·
  subtitle 19 · headline 17 · default 15 · small 13 · caption 12(+Medium/SemiBold 변형).
- 공통 부품 `components/ui/`: Icon(Lucide), Button(primary/accent/secondary/ghost/danger), IconButton, Avatar(ring/dot),
  SearchField, Chip, CountBadge, SectionHeader, ListRow, BrandHeader(워드마크), EmptyState, TextField, Checkbox. 가입 절차 틀
  `OnboardingLayout`, 앱 사용 중 알림 `InAppBanner`(푸시 훅 → `showInAppBanner`). 로고 이미지는 `assets/brand/`.
- 스택 헤더 공통 스타일은 `_layout.tsx` screenOptions. 네이티브는 AppState → react-query `focusManager`(백그라운드 폴링 중지,
  복귀 시 새로고침).
- 서버: `GET /actors?sort=trending|new`(구독 수·등록순, 활동 종료 배우 제외), `GET /me/subscriptions`에 `unreadCount`·`lastMessage`
  + 최근 대화 순(`Subscription.lastReadAt` — 팬 채팅방 조회 때 갱신), `GET /actors/:id/messages?limit&before`(나눠 받기).
- 업로드: `uploadMedia(..., { onProgress, signal })` — 저장소 PUT을 XMLHttpRequest로(진행률), AbortSignal로 취소.

## 제재 사유·작업 기록·배우 활동 종료 (2026-09-28)

- 스키마: `User.sanctionCategory`(ReportCategory)·`sanctionNote`, `Actor.retiredAt`, `AdminAction`(adminId·action·targetType·
  targetId·detail Json). 마이그레이션 `20260928180000_add_sanction_reason_actor_retire_admin_actions`(로컬 DB에서 생성·적용,
  드리프트 0).
- `AuditService`(@Global `AuditModule`): `record()`는 AdminUsersService(정지·차단·해제·역할), ReportsService(승인·기각),
  AdminActorsService(활동 종료·재개)에서. `GET /admin/actions` 최근 100건(대상 이름 포함).
- 정지·차단 API는 `category` 필수(`SanctionReasonDto`/`SuspendUserDto`). JwtStrategy가 `ACCOUNT_SUSPENDED`/`ACCOUNT_BANNED`에
  `reason` 파라미터 → 번역 문구에 사유 분류.
- `PATCH /admin/actors/:id/retire { retired }`. 활동 종료 배우: `/actors` 목록 제외, 구독·결제 검증은 `ACTOR_RETIRED`, 프로필은
  `retiredAt`을 내려줘 앱이 안내.

## 실시간 신호, 요청 제한 계정 단위, 앱 설정 분리 (2026-09-29)

- **실시간(`backend/src/realtime/`)**: `GET /realtime`(SSE, 전역 JWT 가드 그대로 — 앱이 `Authorization` 헤더로 연결).
  이벤트는 내용 없이 `{kind, actorId, messageId?}`만 — `artist-message`(sendBroadcast), `message-removed`(deleteBroadcast,
  신고 승인), `fan-reply`(sendReply). `RealtimeService.publish`가 `pg_notify('toffee_realtime', json)`, 서버마다 `pg.Client`
  하나로 `LISTEN`(끊기면 1초→30초 백오프 재연결) → rxjs Subject. 연결별 수신 대상은 연결 때 + 60초마다 DB에서 다시 읽음
  (`canReceive`: 운영자 전부, 스타·소속사는 볼 수 있는 배우의 모든 신호, 팬은 구독 중인 배우의 스타 메시지·삭제만 — 팬 답장
  신호는 팬에게 안 감). 25초마다 ping, `X-Accel-Buffering: no`, `@SkipThrottle`.
- **앱(`app/src/lib/realtime.ts`)**: `expo/fetch`로 스트림을 읽어(RN엔 EventSource가 없고 헤더도 못 붙여서) SSE를 직접 파싱,
  신호별로 react-query `invalidateQueries`(`messages`·`reply-quota`·`my-subscriptions`·`actor-broadcasts`·`actor-replies`).
  `SessionEffects`에서 로그인 동안 유지, 백그라운드면 끊고 복귀 시 재연결, 구독 목록이 바뀌면 재연결(서버 수신 대상 갱신).
  `useLiveInterval(ms)` — 연결 중이면 폴링 30초(놓친 신호 대비), 끊기면 원래 간격(5초/3초/10초).
  웹 확인: 스타 발송 → 팬 채팅 174ms, 팬 답장 → 스타 답장 화면 97ms, 이벤트 후 추가 요청 1회.
- **요청 제한(`common/guards/user-throttler.guard.ts`)**: `ThrottlerGuard.getTracker`를 JWT 서명이 맞으면 `user:<id>`, 아니면
  IP로. 이유: 모바일 망 CGNAT·호스팅 프록시 뒤에선 여러 팬이 한 IP. 로그인 요청은 여전히 IP 단위라 호스팅 때 프록시 뒤면
  Express `trust proxy` 설정 필요(ops-infra-backlog).
- **앱 설정(`app/app.config.ts`, `eas.json`)**: 젤리 방식 — `APP_VARIANT=production`(eas production 프로필만)일 때만 운영 번들 ID
  `com.toffeechat.app`(잠정), 그 외 `.dev` + 이름 "Toffee Dev" + 스킴 `toffee-dev`. Firebase 설정 파일도 변형별
  (`GoogleService-Info(.dev).plist`, `google-services(.dev).json`, 아직 없음). iOS 권한 문구는 `infoPlist` 기본(영어) +
  `locales/*.json` 6개 언어. 아이콘·스플래시는 **2026-10-15부터** `docs/product/brand/logo/toffee-*.svg`에서 생성(iOS `icon.png` 1024 알파 없음,
  안드로이드 적응형 배경 `#0F1115` + 전경은 지름 60% 원 안에 맞춤, `monochromeImage`, `expo-notifications`의 `icon`
  = `notification-icon.png` 96px 흰 실루엣, 스플래시 400×392 — `splash-overlay.tsx`의 `ICON_ASPECT`와 맞출 것, 앱 안 배너는
  `assets/brand/app-icon-small.png`). 예전엔 `t-icon-black-mono-a.png`에서 생성(배경 `#F3EFFD`), Expo 템플릿의 파란 스플래시 애니메이션(`animated-icon`)은 `splash-overlay`(네이티브 스플래시와
  같은 화면 → 250ms 페이드)로 교체.
  **EAS 연결(2026-10-01)**: `owner: 'toffeechat-team'`(Expo 조직 — 개인 계정 `toffeechat`이 아니라 조직 소유), `extra.eas.projectId`
  `994e5a33-…`. 운영·개발 변형이 같은 EAS 프로젝트(slug `toffee`)를 쓰고 빌드 프로필로만 나뉨. **OTA(2026-10-15)**: `expo-updates` +
  `updates.url = https://u.expo.dev/<projectId>`, eas.json `preview`·`production`에 `channel`(프로필 이름과 같음), `runtimeVersion: appVersion`.
  내려보내기는 `npm run ota -- <프로필> "메시지"`(`app/scripts/ota.mjs` — eas update는 빌드 프로필 env를 안 읽어서 스크립트가 넣어 줌). 절차는
  `device-build.md` 7번.
  **실기기 빌드(2026-10-02)**: 절차는 `device-build.md`. `preview` = 내부 배포 + 데모 서버 + 입장 코드 로그인, Sentry 소스맵 업로드는
  `SENTRY_DISABLE_AUTO_UPLOAD=true`(토큰 넣으면 제거). 카카오 플러그인은 `ios.handleKakaoOpenUrl`·`android.authCodeHandlerActivity`를 꼭
  넘겨야 함(안 넘기면 키 확인만 하고 URL scheme·AppDelegate·Activity를 안 넣음). 네이티브 설정은 리눅스에서도
  `npx expo prebuild --no-install --clean`(eas.json 해당 프로필 env를 export한 상태)으로 뽑아 `ios/*/Info.plist`·`AppDelegate.swift`·
  `*.entitlements`를 확인할 수 있음 — 확인 후 `ios/`·`android/` 삭제, prebuild가 바꾼 `package.json` 되돌리기.
  서버 Sentry `environment`는 `SENTRY_ENVIRONMENT || NODE_ENV`.

## 구매(Purchase)·묶음(Bundle)·방 이용권(Subscription), 성인만 가입 (2026-09-29)

- **두 층 구조**: `Purchase`(결제 단위 — `actorId` 개인 구독 xor `bundleId` 묶음, DB CHECK 제약 `Purchase_target_check`,
  `iap*` 필드는 Subscription에서 여기로 이동) → `Subscription`(사람×배우 방 이용권, 기존 그대로 `@@unique([userId, actorId])`,
  startedAt·lastReadAt·notificationsMuted 유지). `SubscriptionsService.syncAccess(tx, userId, actorIds, prices)`가 유효한 구매로부터
  방 열림/닫힘을 다시 계산: 새로 열리면 startedAt=now + STARTED 이벤트(가격은 배분값), 닫히면 CANCELLED, 이미 열린 방은 손대지 않음
  (개인 → 묶음 전환에도 대화 유지). 구독·해지·검증은 전부 interactive `$transaction` 안에서.
- 마이그레이션 `20260929100000_add_purchases_and_bundles`: 테이블 생성 → 기존 Subscription 한 줄당 개인 Purchase 하나로 백필
  (`gen_random_uuid()`, 가격은 당시 배우 월 가격) → Subscription의 iap 컬럼 삭제. 새 DB·기존 DB 둘 다 드리프트 0 확인.
- 엔드포인트: `POST /bundles/:id/subscribe`(샌드박스 가드), `GET /me/bundles`, `DELETE /me/purchases/:id`, `GET /actors/:id/bundles`,
  `GET /bundles/:id`, `/admin/bundles` CRUD(`BundlesModule`). `DELETE /actors/:id/subscribe`는 개인 구독만 해지하고, 묶음으로만 열린
  방이면 409 `COVERED_BY_BUNDLE`. `GET /me/subscriptions` 각 방에 `coveredBy[{purchaseId, bundle}]`.
- 묶음 가격 배분 `allocateBundlePrice`(정가 비율, 반올림 차이는 마지막 배우). 한계: 개인 구독 중이던 배우를 묶음으로 옮길 땐 그 방이
  이미 열려 있어서 STARTED 이벤트가 새로 안 생김 → 이벤트 기반 "신규 구독 금액" 통계엔 묶음 배분이 일부 빠짐. 정산은 이벤트가
  아니라 Purchase 기준으로 만들 것.
- 스토어 상품 ID: `Actor.storeProductId`·`Bundle.storeProductId`(둘 다 unique, 배우·묶음 통틀어 하나 — `ensureStoreProductIdFree`),
  형식 `^[a-z0-9][a-z0-9_.]{0,99}$`(애플·구글 공통). 예전 `toffee_sub_{uuid}`는 하이픈 때문에 등록 불가였음. 앱 `usePurchaseSubscription(actorId, storeProductId)`.
- `verifyPurchase`: 같은 영수증(iapTransactionId)이 다른 계정이면 409 `IAP_RECEIPT_IN_USE`(예전엔 unique 위반 500), 같은 계정이면
  만료일 갱신. 묶음 결제 검증·상품↔배우 대조·만료 거절·스토어 알림은 결제 연결 때.
- **성인만 가입**: `ParentalConsentStatus.UNDERAGE`(마이그레이션 `20260929090000`), `ADULTS_ONLY`(기본 켜짐, "false"면 예전 부모 동의),
  `adultAgeFor(country)`(minor-age.ts). `GET /me/onboarding-status`에 `minimumAge`. 구독은 `UNDERAGE`면 403. 앱 `onboarding/underage`.
- 운영자 작업 기록: `ACTOR_PRICE`(배우 가격·상품 ID 변경), `BUNDLE_CREATE`/`BUNDLE_UPDATE`, targetType `BUNDLE`.

## 미디어 보기·모아보기·복사·음성 이어 듣기·끊김 표시 (2026-09-29)

- 서버: `GET /actors/:actorId/messages/media?limit&before`(팬, 구독 시작 이후·안 지워진 스타 PHOTO/VIDEO, mediaKey 또는 예전
  mediaUrl, `{ items, total }`). `Message.thumbhash`(마이그레이션 `20260929110000`) — 스튜디오가 올릴 때 `Image.generateThumbhashAsync`로
  사진(영상은 첫 장면) 값을 계산해 broadcast에 실어 보냄(웹은 계산 불가라 없음). 실시간 신호 `artist-message`/`message-removed`가
  `['chat-media', actorId]`도 무효화.
- 앱: 루트에 `GestureHandlerRootView`. `components/zoomable-page.tsx`(RNGH Pinch/Pan/Tap(2) + Reanimated, 확대 중엔 사방 이동·
  바깥 가로 목록 스크롤 끔, 확대 안 됨이면 세로 끌기만 `activeOffsetY/failOffsetX`로 가로 넘기기에 양보, 120px·900px/s 넘으면 닫기,
  배경 투명도 `dismissProgress`(prop 공유값은 React Compiler 규칙 때문에 `.set()`)). `media-viewer.tsx`는 `actorId`가 있으면
  `useChatMedia`를 가로 `inverted` FlatList로(최신이 오른쪽, 왼쪽 끝에서 이전 페이지), 누른 id가 없으면 최대 20페이지까지 더
  불러와 찾음, 없으면 단일 모드. 영상은 현재 페이지만 플레이어 생성. 웹은 `<img>` 기본 드래그가 끌어서 닫기를 가로채서 이미지를
  `pointerEvents="none"` View로 감쌈. `media-gallery/[actorId].tsx` 3열 격자. `MediaTile`은 expo-image + thumbhash placeholder.
- 복사: `expo-clipboard`(SDK 57 호환 버전을 npm으로 — `expo install`은 이 환경에서 expo API 차단). 끊김: `expo-network`
  `useNetworkState`, `components/offline-banner.tsx`(pointerEvents none).
- 음성: `voice-message.tsx`에 id→재생 함수 레지스트리, 끝나면 `nextId`(채팅방이 계산한 다음 최신 음성) 재생. `lib/audio-mode.ts`
  `PLAYBACK_AUDIO_MODE`(playsInSilentMode·shouldPlayInBackground·doNotMix)를 앱 시작과 스튜디오 녹음 종료 때 적용, expo-audio
  플러그인 `enableBackgroundPlayback: true`. 실기기에서 확인 필요(웹은 해당 없음).

## 출시 준비: Docker·설정 점검·공개 약관·부하 테스트 (2026-09-29)

> 2026-10-25: 이 테스트가 다루지 않은 상황(읽기·답장 폭주, 연결 1만+, 큰 DB, 서버 2대)과 출시 전 재테스트 계획은 [`load-test-plan.md`](./load-test-plan.md).

- `backend/Dockerfile`(node:22-slim 2단계, openssl은 Prisma 마이그레이션 엔진용), `docker-entrypoint.sh`(`RUN_MIGRATIONS` 기본 true →
  `prisma migrate deploy` 후 `node --import ./dist/instrument.js dist/main`), `.dockerignore`. 이 세션에선 Debian 패키지 서버가 막혀
  full `node:22` 변형으로 빌드·실행 확인(새 DB에 마이그레이션 25개 적용, `/health/ready`·`/legal/*`·`/support` 200, SIGTERM 즉시 종료).
- `common/config/env-check.ts` — 필수(`DATABASE_URL`, `JWT_SECRET`), 운영(`NODE_ENV=production`)에서 JWT 32자 미만·`ENABLE_DEV_LOGIN`·
  `ENABLE_SANDBOX_SUBSCRIBE`·`API_PUBLIC_URL` 없음이면 `main.ts`가 로그 남기고 `exit(1)`. 외부 서비스 키 누락은 경고만.
  `main.ts`: `TRUST_PROXY`(숫자=홉 수), ~~`enableShutdownHooks()`~~ → 2026-10-25부터 직접 신호 처리(아래 "메시지 유실·중복 방지" 절 — enableShutdownHooks는 DB를 먼저 끊어서 처리 중 요청이 실패했음).
- `GET /health/ready`(`SELECT 1`, 실패 503). 헬스·약관·지원 페이지는 `@SkipThrottle`.
- `legal/` — 약관·개인정보처리방침 초안 원본(`legal-texts.ts`), `GET /legal/:doc`(HTML, `?lang`·Accept-Language로 초안 안내 언어),
  `GET /legal/:doc/sections`(앱 `LegalDocument`가 씀), `GET /support`(`SUPPORT_EMAIL`). 앱 `terms.tsx`/`privacy.tsx`는 서버 글을 받음.
- `backend/scripts/load-test.mjs` — 가짜 구독자 M명을 DB에 넣고 SSE N개를 연 뒤 스타 메시지 발송 시간·신호 도착 분포를 잼(끝나면 정리).
  로컬 결과(연결 3,000·구독자 10,000): 연결 3,000개 동시 열림 약 9초, 발송 API 0.2~0.3초, 신호 도착 p95 0.2초, 메모리 241→545MB.
  이 테스트로 찾아 고친 것: ① SSE `ready`를 방 목록 로드 전에 보내서 그 사이 신호가 버려질 수 있었음 → 로드 후 `ready`
  ② 연결마다 1분마다 방 목록 재조회(3,000개면 DB 부하 상시) → 구독이 바뀌면 `access-changed`(SubscriptionsService가 publish,
  그 사용자 연결만 재조회 + 앱이 인박스 새로고침), 안전 새로고침은 10분 + 흩뜨림 ③ 발송 API가 푸시 전송(FCM 500건씩)을 기다림 →
  기다리지 않음(void, 실패는 원래도 best-effort). 앱 `useRealtimeSync(token)`는 구독 변경 때 재연결하지 않음.

## 커플방 = Actor(kind COUPLE) (2026-09-29)

- 설계: 새 Channel 테이블 대신 **Actor 한 줄 = 방**으로 봄. `Actor.kind`(SOLO/COUPLE), `CoupleMember(coupleId, memberId)`(멤버 삭제는
  Restrict), `Message.senderActorId`(보낸 배우, 기존 스타 메시지는 actorId로 백필). 메시지·구독·구매·묶음·차단·신고·실시간·통계·
  미디어 경로(`actors/<방id>/...`)가 전부 actorId 기준이라 커플방도 같은 코드로 동작. `GlCp` 테이블 삭제. 마이그레이션 `20260929120000_couple_rooms`.
- 권한(`common/authorization/actor-access.ts`): `ensureIsActorSelf`가 커플방이면 멤버 배우 중 selfUserId가 요청자인 배우 id를
  돌려줌(= senderActorId, 운영자면 null). `viewableActorsWhere`에 `{ kind: COUPLE, coupleMembers: { some: { member: <본인/소속사 조건> } } }`
  추가 → 콘솔·실시간 수신 대상·차단·신고 확인이 자동으로 커플방 포함. `roomRetired`(방 또는 멤버 활동 종료)로 구독·묶음 구매 차단.
- 메시지: `withSenders`가 팬 목록·스튜디오 목록·발송 응답에 `sender {id, chatDisplayName, chatProfileImageUrl}`를 붙임. 커플방 푸시
  본문 앞에 "보낸 배우: ". `PushService.notifyActorStaff`는 커플방이면 멤버들의 소속사 직원 전원.
- 조회: `GET /actors?kind=COUPLE`(둘러보기 줄, 기본은 SOLO만), `GET /actors/:id/couples`, 응답에 `kind`·`coupleMembers`. 멤버 중 활동
  종료가 있으면 목록에서 숨김. 스토리 작성은 커플방이면 400 `STORY_NOT_FOR_COUPLE`.
- 운영자: `POST /admin/couples`(멤버 2명·SOLO·같은 쌍 중복 불가, 작업 기록 `COUPLE_CREATE`), 커플방엔 소속사 지정·본인 계정 연결 불가
  (`NOT_FOR_COUPLE`). 공식 사진은 운영자, 대화방 사진·방 이름은 멤버 배우(기존 `chat-profile-image`·`nickname` API가 멤버 권한으로 동작).
- 앱: `Actor.kind/coupleMembers`, `CoupleCard`, 배우 프로필 커플방 절·커플방 멤버 줄, 둘러보기 커플방 줄, 채팅 말풍선 보낸 배우 이름
  (보낸 배우가 바뀌면 묶음 분리), 스튜디오 목록 개인방/커플방 라벨·메시지 보낸 배우, 콘솔 라벨, 운영자 `admin/actors/new-couple`.

## 채팅방 안 검색 (2026-09-29)

- API `GET /actors/:actorId/messages/search?q=&limit=&before=`(`SearchMessagesQueryDto`, q 2~50자) → `MessagesService.searchForFan`.
  범위는 `listForFan`과 같음(구독 시작 이후, `deletedAt: null`, 스타 메시지 OR 본인 답장). 본문은 `contains + mode insensitive`(ILIKE).
  **Prisma `contains`는 `%`·`_`를 이스케이프하지 않아서** "%%"가 전부와 맞았음 → `escapeLike()`로 이스케이프(단위 테스트). 팬 이름에 q가
  들어 있으면 `{{name}}`이 있는 스타 메시지도 같이 찾고, 응답 본문은 personalize 후. 결과는 가벼운 필드(id·senderType·body·mediaType·
  createdAt·sender)만.
- 인덱스: `Message`에 `(actorId, createdAt)`가 없었음(기존은 PK·replyToMessageId뿐) — 팬 대화 나눠 받기·검색·모아보기가 모두 이 조건이라
  `@@index([actorId, createdAt])` 추가(마이그레이션 `20260929130000_message_actor_created_index`). 부분 문자열 검색은 이 인덱스로 방 단위
  행만 훑음 — 방당 메시지가 수만 개가 되면 `pg_trgm` GIN 인덱스 검토.
- 앱: `useChatSearch`(infinite, 30개씩). 채팅 화면에 방 안 검색 바(350ms 디바운스, ▲/▼, 결과 끝에서 다음 결과 묶음). 알림 `focus`와 검색 결과가
  같은 이동 로직을 씀 — 대상이 불러온 목록에 없으면 `fetchNextPage`를 찾을 때까지(최대 `MAX_FOCUS_PAGES`=20 × 50개). 이전엔 알림 focus가
  첫 50개 밖이면 그냥 무시됐음(같이 고쳐짐). 강조 해제 타이머를 별도 effect로 분리(폴링으로 목록이 바뀌면 cleanup이 타이머를 지워 강조가
  안 꺼지던 문제). `IconButton`에 `disabled` 추가.
- 한계: 많이 불러온 상태에서 폴링(연결 끊겼을 때)은 불러온 페이지를 전부 다시 받음 — react-query infinite 기본 동작. 실시간 연결 중엔
  30초 간격이라 부담 작음.

## 정산: 결제 기록(PurchaseCharge)·배분(ChargeAllocation), PC 넓은 화면 (2026-09-29)

- 스키마(`20260929140000_purchase_charges_settlement`): `PurchaseCharge`(결제 1건 — purchaseId는 SetNull로 팬 탈퇴 후에도 남음, actorId/
  bundleId/productName/amountCents/currency 복사, chargedAt/periodEnd, `ChargeSource` SANDBOX/APPLE/GOOGLE, storeTransactionId unique,
  refundedAt, `@@unique([purchaseId, chargedAt])`), `ChargeAllocation`(chargeId Cascade, roomId·actorId·agencyId는 Restrict — 돈 기록이 있는
  배우·소속사는 못 지움), `Agency.revenueSharePercent Int?`.
- `settlements/allocate-charge.ts`: `allocateCharge(amount, rooms)` — 방이 여럿이면 `allocateBundlePrice`(정가 비율), 커플방은 멤버에게 같은
  가중치로 다시 나눔. 반올림은 마지막 몫. `addMonths`는 월말 보정.
- `ChargeLedgerService.record(tx, purchaseId, input)`: 멱등(같은 purchase+chargedAt 또는 storeTransactionId면 기존 행, 동시 생성은 P2002 잡아서
  재조회). 배우 소속사는 `ActorAgencyHistory`에서 chargedAt을 포함하는 행, 이력이 아예 없는 배우만 현재 `agencyId`. 호출처: `subscribe`/
  `subscribeBundle`(SANDBOX), `verifyPurchase`(새 구매 = 첫 결제, 기존 구매의 만료일이 늘었으면 이전 만료 시각에 갱신 결제).
  `fillMissing()`(부팅 시 비동기 + 매시간 cron): 샌드박스 구매는 startedAt + k개월(해지 전·지금 이전), 스토어 구매는 기록이 없을 때 첫 결제만.
  기존 데이터 백필도 이걸로(마이그레이션 SQL엔 백필 없음). 로컬 12건 백필·재시작 후 중복 0 확인.
- `SettlementsService.report(month, { agencyId, includeSandbox })`: 태국 시간 월 범위(`monthRange`), allocation을 결제 순간 소속사 → 배우 →
  방으로 모음, 환불은 refundedCents로 분리. `splitRevenue`: 수수료 = round(gross×fee%), 지급 = round(net×share%), 토피 = 나머지(합 보존).
  수수료·지급은 배우 단위로 계산해 합산(소속사 합계 = 배우 합). `includeSandbox` 기본값 = `ENABLE_SANDBOX_SUBSCRIBE`. `toCsv`는 BOM + 배우별/
  배우×방별.
- API: `GET /settlements?month=YYYY-MM[&agencyId&includeSandbox]`, `GET /settlements/export?...&detail=true`(text/csv) — ADMIN·AGENCY_STAFF,
  `scopeFor`가 직원이면 자기 agencyId로 강제(요청의 agencyId 무시). `PATCH /admin/agencies/:id`에 `revenueSharePercent`(0~100, null = 기본값),
  변경 시 감사 기록 `AGENCY_SHARE`(targetType AGENCY, 이름 해석 추가). 운영자 작업 기록 화면에 빠져 있던 ACTOR_PRICE·BUNDLE_*·COUPLE_CREATE 라벨도 추가.
- 설정: `STORE_FEE_PERCENT`(15), `AGENCY_REVENUE_SHARE_PERCENT`(60, 2026-10-12 — 창립 파트너 3곳은 소속사별 70으로 12개월).
- 앱: `hooks/use-settlements.ts`(`apiClient.getText`로 CSV → Blob 다운로드, 웹에서만 enabled), `components/settlement-report.tsx`(i18n 6개
  언어 — 소속사 콘솔이 태국어일 수 있어서), `admin/settlements`, `console/settlements`. `components/wide-shell.tsx`: 웹 && 폭 ≥ 1024 && 경로가
  /admin·/console이면 루트 Stack을 왼쪽 메뉴(248px) + 내용으로 감쌈(라우트 구조는 그대로). 운영자 메뉴는 `constants/admin-menu.ts`로 분리해
  홈 목록과 공유.
- 남은 일: 스토어 갱신·환불 알림으로 PurchaseCharge 기록(결제 연결 작업), 실제 결제 금액·통화(애플 JWS price/currency, 구글 orderId), 정산 마감
  (월 확정 스냅샷), 지급 처리 기록.

## 스토어 결제·서버 알림, 소셜 로그인 앱 연결 (2026-09-29)

**서버 — 결제**
- `IapVerificationService`가 `StoreTransaction`(originalTransactionId = Purchase.iapTransactionId, storeTransactionId = 결제 건 id(애플
  transactionId / 구글 orderId), productId, purchasedAt, expiresAt, accountToken(애플 appAccountToken / 구글 obfuscatedExternalAccountId),
  storeAmountMilli·storeCurrency)을 돌려줌. 애플 `SignedDataVerifier`는 한 번 만들어 재사용, **운영 환경은 appAppleId(`APPLE_APP_ID`) 필수**
  (예전 코드엔 없어서 운영 검증이 실패했을 것). 설정이 없으면 503(`SERVICE_UNAVAILABLE`, 예전엔 getOrThrow로 500).
- `SubscriptionsService.verifyStorePurchase(userId, dto, expected)`: accountToken ≠ userId → 409 `IAP_RECEIPT_IN_USE`, 만료 → 400
  `IAP_EXPIRED`, productId로 `Actor.storeProductId`/`Bundle.storeProductId` 조회(없으면 `IAP_PRODUCT_UNKNOWN`), 기대한 배우·묶음과 다르면
  `IAP_PRODUCT_MISMATCH`(예전엔 상품 확인이 없어서 싼 상품 영수증으로 비싼 방을 열 수 있었음). `upsertStorePurchase`: 같은 구독 인스턴스면
  만료일만 늘림(줄이지 않음), 새 구매면 판매 가능 확인. 결제 기록은 storeTransactionId로 멱등. 라우트: `POST actors/:id/verify-purchase`(기존 응답
  모양 유지), `POST bundles/:id/verify-purchase`, `POST me/purchases/restore`(최대 20개, 건별 결과).
- 스토어 알림: `store-notifications.controller.ts` — `POST /iap/apple/notifications`(signedPayload JWS 검증 → `appleStoreEvent`),
  `POST /iap/google/notifications`(Pub/Sub 푸시 OIDC 토큰을 `GOOGLE_RTDN_AUDIENCE`·`GOOGLE_RTDN_SERVICE_ACCOUNT_EMAIL`로 확인, 미설정이면
  404 → base64 data → `googleStoreEvent`, 결제·유예 알림은 Play API로 최신 상태 재조회). 둘 다 `StoreEvent`(PAID/GRACE/EXPIRED/REFUNDED/
  IGNORED)로 바꿔 `applyStoreEvent`에 넘김. PAID인데 우리 구매가 없으면 accountToken의 사용자로 생성(앱이 결제 직후 죽은 경우), 없으면 무시.
  REFUNDED는 `ChargeLedgerService.markRefunded(storeTransactionId)` + 구매 닫기. `sweepExpired`(매시간): `iapExpiresAt < now - IAP_EXPIRY_GRACE_HOURS(24)`.
- 스토어 구매 해지 요청(`cancelPurchase`/`unsubscribe`)은 409 `IAP_MANAGE_IN_STORE`. `listMine().coveredBy[].iapPlatform`으로 앱이 미리 분기.
- `PurchaseCharge.storeAmountMilli`·`storeCurrency`(마이그레이션 `20260929150000_charge_store_amount`) — 정산 금액(amountCents, 바트 정가)과
  별개로 실제 청구액 대조용.
- 테스트: `store-purchases.spec.ts`(메모리 DB — 상품 불일치·만료·다른 계정·묶음·복원·스토어 해지 거절·갱신 멱등·accountToken 생성·만료/환불/
  유예·만료 정리, 애플·구글 알림 해석, 구글 orderId 갱신 판별·micros 변환).

**서버 — 로그인**: `GOOGLE_CLIENT_ID`·`APPLE_CLIENT_ID`·`LINE_CHANNEL_ID` 쉼표 목록 허용(애플 idToken aud = 번들 ID라 `.dev` 빌드가 막혔음, LINE은
idToken aud로 채널 선택). 카카오는 `KAKAO_APP_ID`가 있으면 `/v1/user/access_token_info`의 app_id를 확인(토큰 바꿔치기 방지). 설정 없으면 거절.

**앱**
- `lib/social-sign-in.ts`(네이티브, 젤리 이식 — 운영/개발 키를 `extra.isProductionVariant`로 선택, 안드로이드도 분리) / `.web.ts`(구글만) +
  `components/social-login-buttons.tsx` / `.web.tsx`(구글 GIS `renderButton`, popup → credential = idToken). Metro 플랫폼 확장자로 웹 번들에
  네이티브 SDK가 안 들어감. `login.tsx`: `/auth/<provider>`로 교환, 개발 로그인 카드는 `__DEV__ || EXPO_PUBLIC_ENABLE_DEV_LOGIN`. 로그아웃 시
  `signOutProviders`.
- `app.config.ts`: `usesAppleSignIn`, `expo-apple-authentication`·LINE 플러그인은 항상, 구글(iosUrlScheme)·카카오(nativeAppKey)·네이버(urlScheme)
  플러그인은 키가 있을 때만(키 없이도 빌드), 카카오 maven 저장소, `extra.isProductionVariant`. `expo config --type prebuild`로 키 있는/없는 경우 해석 확인.
  **네이티브 빌드(EAS)는 아직 안 돌려 봄** — 첫 빌드 때 SDK 링크(static frameworks + Firebase) 확인 필요.
- `hooks/use-store-purchase.ts`(`.web.ts`는 항상 unavailable): `useIAP` + 대기 중 구매 Promise(ref), 결제창에 appAccountToken/obfuscatedAccountId
  = 사용자 id, 성공 → verify-purchase → `finishTransaction`(서버 확인 실패면 끝내지 않아 다음 실행에 재시도), 대기 없는 거래(재실행 시 재전달)는
  restore로. 복원은 `getAvailablePurchases()` → restore. 구독·묶음 구독 화면은 `available`이면 스토어, 아니면 샌드박스. `lib/store-subscriptions.ts`:
  스토어 구독 관리 URL. 예전 `use-purchase.ts`(쓰이지 않던 배우 전용 훅) 삭제.

## 정산 마감 SettlementClose (2026-09-29)

- 스키마 `SettlementClose { month(PK, YYYY-MM), closedAt, closedById, snapshot Json }`(마이그레이션 `20260929160000_settlement_close`).
- `SettlementsService.report`: 마감한 달이면 snapshot(소속사 범위만 필터·합계 재계산) + `closed {at, byId, byName}`, 아니면 `compute()`.
  `compute`: 이 달 결제(기존) + **조정** — `chargedAt < from`이고 `createdAt` 또는 `refundedAt`이 이 달인 allocation 중, 결제 달(`monthOf`)이
  마감됐고 그 사건 시각이 `closedAt` 이후인 것만(늦은 기록 +, 환불 −). 마감 안 한 달의 결제는 조정 없이 그 달 안에서 환불 처리.
  `splitRevenue(gross + adjustment)` — 음수 가능. 응답·CSV에 `adjustmentCents`, CSV에 status 열.
- `close(adminId, month)`: 끝난 달만(`SETTLEMENT_NOT_ENDED`), 중복 불가, 첫 결제 달부터 앞 달이 모두 마감돼야 함(`SETTLEMENT_CLOSE_ORDER`), 감사
  `SETTLEMENT_CLOSE`(targetType SETTLEMENT). `reopen`: 뒤 달이 마감돼 있으면 거절(`SETTLEMENT_REOPEN_ORDER`), 감사 `SETTLEMENT_REOPEN`.
  API `POST|DELETE /settlements/:month/close`(ADMIN). 사건 시각은 "기록된 시각"(환불 알림 도착 시각)이라 마감은 달이 끝난 뒤에만 허용 → 마감 뒤
  사건은 항상 뒤 달에 떨어짐.
- 테스트: `settlements.service.spec.ts`(메모리 DB — 마감 후 환불 −조정, 늦은 기록 +조정, 마감 전 환불은 조정 없음, 순서·중복·미종료 거절).
  로컬 확인: 8월 마감 → 8월 결제 환불 → 9월 조정 −฿99, CSV 반영.
- 앱: `useSettlementClose`, 정산 화면 마감 상태 줄(자물쇠·마감/마감 취소 버튼 — `canClose`는 운영자 화면만), 조정 카드·열.

## 스타 미발송 환불 IdleRefund + 환불 기준 경고 (2026-09-29)

- (같은 날 이어서 `refund.service.ts` `RefundService`로 이름 바꾸고 활동 종료 사유 추가 — 아래 절) 판정 `IdleRefundService.candidates(userId)`: 내 `PurchaseCharge` 중 `refundedAt null`이고
  `periodEnd ∈ (now − IDLE_REFUND_REQUEST_DAYS(7), now]`, 그 결제의 `ChargeAllocation.roomId`(묶음이면 여러 방) 전부에서 `[chargedAt, periodEnd)` 동안
  `Message(senderType ARTIST, deletedAt null)` 0개. allocation이 없는 결제는 대상 아님. 팬 답장은 안 봄.
- 요청 `request(userId, chargeId)`: 후보 재확인 → SANDBOX `refundedAt` 직접, GOOGLE `IapVerificationService.refundGoogleOrder(orderId)`
  (`POST .../orders/{orderId}:refund?revoke=false` — 그 주문만, 구독 유지. 서비스 계정 "주문 관리" 권한) 후 `ledger.markRefunded`, APPLE은
  `STORE_GUIDED` + `https://reportaproblem.apple.com/`(서버 환불 API 없음). 기록 `RefundRequest { chargeId, userId, reason 'STAR_IDLE', source, status }`
  `@@unique([chargeId, reason])` — 구글/테스트는 행을 먼저 만들고(P2002면 이미 처리) 환불 실패 시 지움(중복 클릭 방지). 마이그레이션
  `20260929200000_refund_request`. API `GET /me/refunds/idle`, `POST /me/refunds/idle/:chargeId`.
- **스토어 환불 알림 보정**: `applyStoreEvent(REFUNDED)`에서 환불된 `storeTransactionId`의 `periodEnd`가 이미 지났으면 결제만 환불 처리하고
  구매(방)는 닫지 않음 — 지난달만 환불한 경우 지금 기간 이용이 끊기지 않게. 현재 기간 결제나 transactionId 없는 REVOKED는 전처럼 닫음.
- 경고 `notifications/idle-reminder.ts`: `refundDays`(`IDLE_REFUND_DAYS`, 30) 추가, `idleStage`가 27~28일 → 27, 29일 → 29(그 구간엔 7일 반복 28 대신),
  `refundWarningLeft(stage)`로 경고 단계면 배우 + `notifyActorStaff` + ADMIN(ACTIVE) 전원에 `idleRefundTitle/Body`. 30~34일은 반복 단계 28 < 저장된 29라 안 울림.
- 앱: `components/idle-refund-section.tsx`(구독 관리 ListHeader 맨 위, 대상 없으면 안 보임). mutation은 구역에 둠 — 환불되면 카드가 목록에서 빠져서
  카드 안 콜백은 안 불림(처음엔 결과 문구가 안 보였음). 테스트: `idle-refund.service.spec.ts`, `idle-reminder.spec.ts`, `store-purchases.spec.ts`.

## 환불 확장: 활동 종료·입대 + 운영자 목록 (2026-09-29)

- `subscriptions/refund.service.ts` `RefundService`(이전 IdleRefundService). 후보 조회: `refundedAt null`, `periodEnd > now − REFUND_REQUEST_DAYS`,
  `chargedAt ≤ now`인 내 결제마다 사유 하나 — **ACTOR_RETIRED** 먼저: 결제의 allocation 방이 전부 종료(`roomsEndedAt` — 방의 종료 시각 = 방 `retiredAt`과
  커플 멤버 `retiredAt` 중 가장 이른 것, 묶음은 그중 가장 늦은 것)이고 종료 시각 `< chargedAt + RETIRE_REFUND_DAYS(14)`·`< periodEnd`·`≤ now`
  (결제 전 이미 종료된 방의 갱신 결제도 대상) → 기간 중에도 바로 요청, 기한 `periodEnd + 7일`. 아니면 **STAR_IDLE**(기존 규칙). 재개하면 `retiredAt null`이라 후보에서 빠짐.
- API 이름 정리: `GET /me/refunds`, `POST /me/refunds/:chargeId`(앱만 쓰던 `/me/refunds/idle`은 제거). `RefundRequest.reason`에 `ACTOR_RETIRED`.
- 활동 종료 알림: `AdminActorsService.setRetired`가 새로 종료할 때만(`wasRetired` 아니면) 그 배우 방 + 들어 있는 커플방(`CoupleMember.memberId`)의
  활성 구독 팬에게 `retiredFanTitle/Body` 푸시(AdminModule이 NotificationsModule import).
- 운영자 목록: `AdminRefundsController` `GET /admin/refunds?reason=`(ADMIN) → `RefundService.adminList` — 최근 200건, 팬(지금 닉네임·이메일, 탈퇴면 null),
  결제의 allocation 배우·소속사, `charge.refundedAt`(애플 안내 건이 실제로 환불됐는지 — 애플 REFUND 알림이 채움). 앱 `app/admin/refunds.tsx`(한국어 전용).
- 확인: 단위 테스트(기간 중 종료 즉시 대상·14일 지나 종료는 아님·결제 전 종료된 방 갱신 결제는 대상·묶음 일부 종료는 아님), 로컬에서 Chanon 종료 →
  팬 후보 ACTOR_RETIRED → 환불 → 운영자 목록 → 재개·데이터 정리.

## 검색 속도: pg_trgm GIN 색인 (2026-09-29)

- `ILIKE '%…%'`(Prisma `contains` + `mode: 'insensitive'`)는 btree를 못 써서 행이 늘면 전체를 훑음. 가장 커질 두 곳에 글자 조각 색인:
  `Message.body`(방 안 검색 — 팬 답장까지 한 테이블이라 인기 배우는 `[actorId, createdAt]` 범위도 큼), `User.displayName/nickname/email`(운영자 회원 검색).
  배우·소속사 이름은 행이 적어서 안 넣음.
- 스키마: generator `previewFeatures = ["postgresqlExtensions"]`, datasource `extensions = [pg_trgm]`, `@@index([body(ops: raw("gin_trgm_ops"))], type: Gin,
  map: ...)` — 스키마에 적어야 `migrate diff` 드리프트 검사가 색인을 지우라고 안 함. 마이그레이션 `20260929190000_search_trigram_index`
  (`CREATE EXTENSION IF NOT EXISTS pg_trgm` 포함 — 운영 DB가 확장 설치를 허용해야 함, RDS·Cloud SQL·Supabase·Neon 모두 기본 허용).
- 확인: `EXPLAIN`(seqscan off)에서 한국어 `'%사랑해요%'`·영문 모두 `Bitmap Index Scan on Message_body_trgm_idx`. 한계: 검색어가 2글자면 3글자 조각이
  없어서 색인 효과 없음(결과는 정확, 기존처럼 훑음). 쓰기 비용이 조금 늘어남(GIN) — 메시지 쓰기 빈도 대비 문제없는 수준.
- 같이: `escapeLike`를 `common/utils/escape-like.ts`로 옮기고 배우·소속사·운영자 배우/회원 검색에도 적용(`%` 하나로 전부 나오던 것).

## 정산 지급 기록 SettlementPayout (2026-09-29)

- 스키마 `SettlementPayout { id, month → SettlementClose(onDelete Restrict), agencyId?, actorId?, payeeKey, name, amountCents, paidAt, reference?, memo?,
  recordedById?, createdAt }`, `@@unique([month, payeeKey])`(마이그레이션 `20260929180000_settlement_payout`). `payeeKey`는 `agency:<id>` | `actor:<id>` —
  nullable 두 열에 unique를 걸면 null끼리 안 막혀서 따로 둠. agency/actor는 관계 없이 id + 그때 이름(`name`)만(지워져도 기록 보존).
- `SettlementsService.recordPayout(adminId, month, dto)`: 마감한 달만(`SETTLEMENT_NOT_CLOSED`), 받는 쪽은 snapshot에서 찾음 — `agencyId`면 소속사 그룹
  합계, `actorId`면 무소속 그룹(agencyId null) 안의 배우. 둘 다/둘 다 없음/없는 받는 쪽/지급액 ≤ 0이면 `SETTLEMENT_PAYOUT_INVALID`, 중복은
  `SETTLEMENT_PAYOUT_EXISTS`. `amountCents` 생략 시 표의 지급액. 감사 `SETTLEMENT_PAYOUT`(detail payee·amountCents·expectedCents).
  `deletePayout`: 감사 `SETTLEMENT_PAYOUT_DELETE`. `reopen`: 지급 기록이 있으면 `SETTLEMENT_REOPEN_PAID`.
- API(ADMIN): `POST /settlements/:month/payouts`(`SettlementPayoutDto`), `DELETE /settlements/:month/payouts/:payoutId`(204).
  `report()` 응답에 `payouts[]`(마감한 달만, 소속사 범위면 그 소속사 것만 — 소속사 직원은 자기 것만 봄), CSV 요약에 `paid_at` 열.
- 앱: `components/settlement-payout.tsx` `PayoutBar`(표 아래 한 줄 — 지급 완료/보낼 금액/음수 안내, 운영자면 기록 폼·지우기), `useSettlementPayouts`.
  날짜만 입력받아 `YYYY-MM-DDT12:00:00+07:00`으로 보냄(어느 시간대에서도 같은 날). 테스트: `settlements.service.spec.ts` "정산 지급 기록".

## PC 웹 소셜 로그인(authorization code) (2026-09-29)

- 서버: `POST /auth/{kakao|naver|line}/web`(`WebCodeLoginDto` code·redirectUri·state) → `AuthService.verify{Kakao|Naver|Line}WebCode`: redirectUri의
  origin이 `WEB_LOGIN_ORIGINS`(쉼표)에 있어야 함(없으면 웹 로그인 꺼짐) → 토큰 교환(카카오 `kauth.kakao.com/oauth/token` REST 키 + 선택 client
  secret, 네이버 `nid.naver.com/oauth2.0/token` client id/secret + state, LINE `api.line.me/oauth2/v2.1/token` 웹 채널 id/secret) → 기존
  `verifyKakaoToken`(앱 ID 확인 포함)·`verifyNaverToken`·`verifyLineToken`(aud로 채널 선택 — `LINE_WEB_CHANNEL_ID`가 `LINE_CHANNEL_ID` 목록에 있어야 함).
  로그인 제한(5회/분)은 앱 로그인과 같음. 테스트: 허용 안 된 origin·설정 없음은 외부 호출 없이 거절, 카카오·LINE 교환 흐름(fetch 목).
- 앱(웹): `lib/social-sign-in.web.ts` — `startRedirectLogin`(state = 16바이트 무작위, `sessionStorage`에 `provider:state`, redirect `<origin>/oauth/<provider>`,
  LINE은 scope `profile openid`), `consumeRedirectState`(1회용). `app/oauth/[provider].tsx`: state 확인 후 1회만 서버 호출(ref 가드) → `login()`, AuthGate는
  `oauth`를 로그인 화면처럼 취급. 버튼 색·순서는 `components/social-button-style.ts`로 앱·웹 공유. 키: `EXPO_PUBLIC_WEB_KAKAO_REST_API_KEY`·
  `EXPO_PUBLIC_WEB_NAVER_CLIENT_ID`·`EXPO_PUBLIC_WEB_LINE_CHANNEL_ID`. 브라우저 확인: 버튼 → 카카오 authorize URL(client_id·redirect_uri·state),
  위조 state 거절(서버 호출 없음), 맞는 state면 code 1회 전송.
- 애플 웹은 Services ID + client secret(JWT, .p8 서명)가 필요해서 보류. → 2026-09-29 추가: `POST /auth/apple/web` →
  `AuthService.verifyAppleWebCode` — `ensureWebRedirect` → `apple-signin-auth` `getClientSecret`(ES256, iss 팀 ID, sub Services ID, 5분) →
  `getAuthorizationToken` → `verifyIdToken(audience = APPLE_WEB_SERVICES_ID)`. env `APPLE_WEB_SERVICES_ID`·`APPLE_TEAM_ID`·`APPLE_SIGNIN_KEY_ID`·
  `APPLE_SIGNIN_PRIVATE_KEY`(\n 한 줄). 앱: `WEB_KEYS.apple`(`EXPO_PUBLIC_WEB_APPLE_SERVICES_ID`), authorize에 **scope 없이 `response_mode=query`** —
  name/email scope를 넣으면 애플이 form_post만 허용해서 정적 웹(/oauth/apple)으로 못 받음. 그래서 웹 신규 가입은 이메일 없이 생김(웹은 기존 계정
  로그인 용도). 회원 식별값(sub)이 앱과 같으려면 Services ID를 iOS App ID와 같은 그룹(Primary App ID)으로. 애플은 https Return URL만 → localhost
  확인 불가, 브라우저 확인은 authorize URL·state·서버 호출까지. 테스트: `auth.service.spec.ts`(가짜 애플 서버 `_setFetch` — client secret 서명·
  audience 불일치 거절).

## 보안 점검 (2026-09-29)

범위: 인증(JWT 전략·역할 가드·공개 경로 21개), 운영자 컨트롤러 역할, 공개 배우 응답 필드, 스토리·신고 접근, 법률 HTML 이스케이프, 결제·스토어
알림, 정산, 웹 로그인, 의존성.
- 문제없음: JWT는 매 요청 DB에서 역할·정지·탈퇴 재확인, 운영자 경로 전부 `@Roles(ADMIN)`, 공개 배우 응답에 계정·이메일 없음, 스토리·신고는
  구독/열람 권한 확인, 법률 페이지 escapeHtml, 정산 소속사 범위 강제, 웹 로그인 state·허용 origin.
- 고침: ① **스토어 알림 순서** — 애플·구글 알림은 순서 보장이 없어서 옛 EXPIRED가 갱신 뒤에 오면 결제한 팬의 방을 닫았을 것 → EXPIRED에
  알림의 만료 시각을 싣고(구글은 API로 최신 상태 재조회), 아직 미래거나 우리가 아는 만료일보다 옛날이면 무시. ② **동시 결제 확인** — 같은
  영수증이 동시에 두 번 오면 `iapTransactionId` 고유 제약으로 500 → P2002면 기존 구매 경로로 한 번 더. ③ **정산 CSV 수식 주입** — =,+,-,@로
  시작하는 글자 칸 앞에 `'`(숫자는 제외). ④ 의존성: `npm audit fix`(비파괴)로 multer(업로드 DoS)·firebase-admin 계열 갱신. 남은 4건은 Prisma
  CLI 쪽(mysql2·deepmerge-ts — Postgres 런타임과 무관, 고치려면 Prisma 메이저 다운그레이드라 보류). 앱은 high/critical 없음(moderate 21, Expo 빌드 도구).
- 알고 두는 위험: 웹은 로그인 토큰을 localStorage에 둠(XSS가 나면 탈취 가능 — 사용자 입력을 HTML로 그리는 곳 없음, React가 이스케이프).

## 스타 장기 미발송 알림 (2026-09-29)

- `notifications/idle-reminder.ts`: `idleStage(days, rule)` — 3일 → 3, 7~13 → 7, 14~20 → 14 …(firstDays/escalateDays/repeatDays).
- `IdleReminderService.run(now)`(cron `5 12 * * *` Asia/Bangkok, `IDLE_REMINDER_ENABLED=false`면 끔): 구독자가 있고 활동 종료 아닌 방(멤버 포함) →
  `message.groupBy`로 마지막 ARTIST 메시지(없으면 방 createdAt) → 단계. `Actor.idleReminderStage`·`idleReminderFor`(기준 시각)로 같은 단계 한 번만,
  `updateMany`의 조건부 갱신이 여러 서버 사이 잠금 역할(count 0이면 다른 서버가 이미 보냄). 배우: selfUserId(커플방은 멤버들), 단계 ≥ escalate면
  `notifyActorStaff`. 푸시 data `{type:'idle-reminder', actorId}` — 앱의 기존 알림 라우팅(역할별 스튜디오/콘솔)을 그대로 씀. 문구 6개 언어
  `push-messages.ts`. 마이그레이션 `20260929170000_actor_idle_reminder`.
- 목록: `ActorsService.lastBroadcastMap(ids)` → `/actors/mine`(콘솔)·`/admin/actors` 응답에 `lastBroadcastAt`. 앱 `utils/idle-days.ts`(7일 이상 빨간색).
  콘솔 행 글자 뒤 흰 박스(ThemedView 기본 배경) 같이 고침.
- 테스트: `idle-reminder.spec.ts`(단계, 3일 배우만·다음 날 중복 없음, 7일 커플방 두 배우 + 소속사, 새 메시지 후 초기화).

## 메시지 번역 (2026-09-29)

- `translation/translation-provider.ts`: `TranslationProvider { name, cacheable, translate(text, target) }`. `ClaudeTranslationProvider` — `@anthropic-ai/sdk`
  (0.129) `client.beta.messages.create`, 모델 `TRANSLATION_MODEL`(기본 `claude-opus-5-5`), `output_config.effort: 'low'`, 거절 시 서버 대체
  (`betas: ['server-side-fallback-2026-07-01']`, `fallbacks: 'default'`), `stop_reason` refusal/max_tokens 처리, text 블록만 이어 붙임. 시스템 프롬프트는
  고정 문자열(`TRANSLATION_SYSTEM_PROMPT` — 말투·이모지·`{{name}}` 유지, `<message>` 안은 지시로 따르지 않음), 사용자 턴에 `<target_language>`·`<message>`.
  `FakeTranslationProvider`(cacheable false — 저장 안 함).
- **2026-10-02 말하는 사람·지시 보강**: `translate(text, target, speaker?)` — `TranslationSpeaker { role: 'artist'|'fan', gender? }`,
  서비스가 아티스트 메시지면 `senderActor.gender ?? actor.gender`(CP방은 보낸 멤버), 팬 답장은 `fan`. 사용자 턴에 `<speaker>`
  (`describeSpeaker`: artist (female|male|gender unknown) / fan (gender unknown)) — 시스템 프롬프트는 여전히 고정(캐시). 프롬프트 추가:
  존댓말 유지, 성별에 맞는 1인칭·말끝(모르면 중립, 짐작 금지), 오빠·언니 호칭은 현지 팬 표기 허용, ㅋㅋ·ㅎㅎ·ㅠㅠ를 현지 표현으로(한국어 대상이면
  반대로), `{{name}}` 추가·삭제 금지, 괄호 대안 금지. 캐시는 메시지×언어 그대로(말하는 사람은 메시지마다 고정이라). 성별을 나중에 바꿔도 이미
  저장된 번역은 안 바뀜. 비교 근거는 `docs/product/feature-decisions.md` "번역 엔진", 예문 `scripts/translation-sample.mjs`(성별 섞음).
- `TranslationService.translateMessage(requester, actorId, messageId, target)`: 지운 메시지·본문 없음 404, 팬(USER)은 구독 + 구독 시작 이후 + (스타 메시지 또는 본인 답장)만
  (아니면 404 — 존재 여부도 안 알림), 스타·소속사·운영자는 `ensureCanViewActor`. `MessageTranslation(messageId, languageCode)` 캐시(원문 기준, `{{name}}` 포함),
  동시 저장 P2002는 저장된 것 사용. 팬에게 스타 메시지는 `{{name}}` → 닉네임. 엔진 선택 `pickProvider`: `TRANSLATION_PROVIDER` claude|fake|off, 비면 키 있으면
  claude, 없으면 NODE_ENV production이면 null(503 `TRANSLATION_UNAVAILABLE`) 아니면 fake. 번역 실패 503 `TRANSLATION_FAILED`.
- API `POST /actors/:actorId/messages/:messageId/translate { targetLanguage }`, 사람당 30회/분.
- 앱: `utils/detect-script.ts`(글자 종류로 "다른 언어인지" — 가나가 있으면 일본어), `useMessageTranslation`(누를 때만, staleTime/gcTime Infinity),
  `components/translatable-text.tsx`(원문 + 번역 보기/숨기기) — 채팅 스타 말풍선·스튜디오 팬 답장.
- `scripts/translation-sample.mjs`: 빌드 후 예문 × 언어로 실제 호출(키 필요, 비용 발생).
- 테스트 `translation.service.spec.ts`(한 번만 번역·캐시·{{name}}, 팬 권한, 가짜 미저장·꺼짐, 엔진 선택, 프롬프트).

## 앱 자동 테스트 (2026-09-29)

- 단위: `app/vitest.config.ts`(`@` 별칭, `src/**/*.test.ts`, node 환경) — 화면 없이 순수 로직만(`utils/*`, 로그인 버튼 순서). 정산 달 계산은
  `utils/month.ts`로 옮김(훅 파일이 react-native를 불러서 테스트에서 못 씀). `npm test`, CI app 잡에도 추가.
- 끝-끝: `app/e2e/run.mjs`(Playwright 1.56, `npm run e2e`) — 서버(시드, 개발 로그인·샌드박스 구독 켜짐)·`expo start --web`을 띄운 상태에서 새 팬 가입(약관·
  생년월일·닉네임) → 구독 → 배우 발송(API, 배우 본인 계정)이 채팅방에 닉네임으로 보임 → 답장 → 방 안 검색. 끝나면 보낸 메시지 삭제·팬 해지·탈퇴.
  실패 화면 `e2e/last-failure.png`. CI엔 안 넣음(서버·DB·웹을 다 띄워야 해서, 필요해지면 별도 잡).
- 발견: 웹 첫 화면이 미리 그려진 뒤 앱 코드가 붙는 동안 입력한 값이 초기값으로 되돌아감, Playwright `fill`은 RN 웹 TextInput 상태를 안 바꿀 때가 있음 →
  `networkidle` 대기 + 한 글자씩 입력. 사람이 쓸 때는 문제없음(입력 이벤트가 정상).
- 설치 주의: npm 10(Node 22 기본)의 의존성 계산 버그(`Cannot read properties of null (reading 'edgesOut')`)로 `npm install -D vitest`가 실패 —
  `npx npm@11 install -D <패키지> --package-lock-only`로 잠금 파일을 만든 뒤 `npm ci`. `--legacy-peer-deps`로 설치하면 잠금 파일에서 peer 패키지가 빠져
  CI의 `npm ci`가 실패하니 쓰지 말 것.

## 데모 서버: 입장 코드·데이터 넣기 (2026-10-01)

- 호스팅: Railway 프로젝트 `toffee-demo`(서버 + Postgres, 싱가포르). 서비스 Root Directory `/backend`, 설정은 `backend/railway.json`
  (Root Directory를 따라가지 않아 서비스 설정에 `/backend/railway.json`을 절대 경로로 지정). 포트는 Railway가 주는 `PORT`(8080).
- 데모는 `NODE_ENV=development` — 소셜 키 전이라 `/auth/dev-login`·샌드박스 구독이 필요한데 production이면 `env-check`·`DevOnlyGuard`가 막음.
- **`DEV_LOGIN_CODE`**: 있으면 `AuthService.devLogin`이 `dto.code`를 sha256 다이제스트끼리 `timingSafeEqual`로 비교, 틀리면
  401 `DEV_LOGIN_CODE_INVALID`(upsert 전이라 계정도 안 생김). 앱 `login.tsx` 개발 로그인 카드에 코드 칸, `e2e/run.mjs`는 `DEV_LOGIN_CODE`
  환경변수가 있으면 같이 입력. 무차별 대입은 전역 스로틀(분당 60)뿐이라 코드는 길게(단어 3개 이상).
- **`DEMO_SEED`**: 시드 본문을 `src/demo/demo-seed.ts`(`seedDemo(prisma)`)로 옮겨 `nest build`에 포함, `prisma/seed.ts`는 로컬용 래퍼.
  `docker-entrypoint.sh`가 마이그레이션 뒤 `node dist/demo/seed-cli.js` — `true`=회원 0명일 때만, `reset`=항상, production=무시
  (`decideSeed`). 실패해도 서버는 켬(로그). 시드가 지우는 테이블에 RefundRequest·Settlement*·AdminAction·ActorFanBlock·
  SubscriptionEvent·PushDevice·ParentalConsent 추가(Restrict FK로 초기화가 막히던 것).
- **운영자 화면 데모 초기화**(같은 날 추가): `DemoModule` — `GET /admin/demo`(`{enabled}`), `POST /admin/demo/reset`(ADMIN, 분당 3회,
  `isDemoServer`가 아니면 404). `prisma.$transaction(tx => seedDemo(tx), { timeout: 60s })` — `seedDemo`는 `Prisma.TransactionClient`를
  받음. 시드의 소속사·배우·묶음·데모 회원은 `DEMO_IDS` 고정 UUID(`00000000-0000-4000-8000-…`) — JWT `sub`가 그대로 유효해서
  초기화 뒤에도 데모 계정 로그인이 유지됨(JwtStrategy가 매 요청 회원을 다시 읽음). `DEMO_SEED` 해석은 `src/demo/demo-mode.ts`로 공유.
- **웹 데모 빌드**(같은 날): `app.config.ts` `web.output`을 `'static'` → `'single'`. static은 빌드 때 기본 언어(영어)로 HTML을 그려서
  ko/th 브라우저에서 하이드레이션 불일치(React #418)와 첫 화면 깜빡임이 남. SPA라 Cloudflare Pages가 없는 경로를 `index.html`로 돌려줘
  동적 경로(`/actor/[id]`)도 별도 `_redirects` 없이 직접 열림. Pages 설정: 루트 `app`, 빌드 `npm run build:web`(`expo export -p web`),
  출력 `dist`, 변수 `EXPO_PUBLIC_API_URL`·`EXPO_PUBLIC_ENABLE_DEV_LOGIN=true`·`EXPO_PUBLIC_SUPPORT_EMAIL`·`NODE_VERSION=22`.
  서버 CORS는 `app.enableCors()`(전체 허용)라 추가 설정 없음.
- **데모 로그인 간소화**(2026-10-15): `app/src/lib/demo-entry.ts` — 역할(`agency`/`artist`/`fan`/`admin`) → 시드 고정 계정 이메일
  (`staff@`·`caramel-self@`·`fan1@`·`admin@toffee.demo`). 서버는 그대로 `/auth/dev-login`(이메일+코드), 운영자 코드 분리도 서버 몫.
  링크 `?demo=<코드>&as=<역할>`은 모듈 로드 때 한 번 읽고(`readLinkOnce`, `SHOW_DEV_LOGIN`인 웹만) `history.replaceState`로 `demo`·`as`만
  지움 — AuthGate가 `/login`으로 replace하면서 검색어가 사라지기 전에 잡으려고 `_layout.tsx`에서 import. 파라미터 이름이 `code`가 아닌 건
  `/oauth/<회사>?code=` 복귀와 안 겹치게. 로그인 화면이 `takeDemoLink()`로 한 번만 소비해 자동 dev-login, 이미 토큰이 있으면
  `_layout`의 `useDemoLinkSwitch`가 먼저 `logout()`. 코드·마지막 역할은 `preference-storage`(`toffee_demo_code`/`toffee_demo_role`, 운영자는 저장 안 함).
  2026-11-26: 역할 → 이메일 표를 `app/src/utils/demo-roles.ts`(순수 함수, `demo-roles.test.ts`)로 옮기고 주소 전용 역할 `fan2`(`fan2@`)·`former`
  (`former-staff@toffee.demo`, AGENCY_STAFF)를 추가. 로그인 칸 버튼은 `visibleDemoRoles({ showAdmin })` — `DEMO_ROLES` 순서대로 전부, 운영자만 조건부
  (처음엔 fan2·former를 주소 전용으로 숨겼다가 같은 날 사용자 결정으로 다 보이게). 서버는 손대지 않음: `AuthService.devLogin`이 공용 코드·소속사별 코드 모두 `@toffee.demo`면 받고(11-24 점검 규칙),
  `as=fan1`은 `parseDemoRole`이 `fan`으로 바꿈(버튼 라벨 `welcome.demoRole.fan` = "팬 1").
  접속 기록 역할은 계정 role로 나눠 `former`는 agency, `fan2`는 fan으로 잡힘.


## 채팅방 묶음 기준·헤더·대화방 프로필 카드 (2026-10-02)

- 말풍선 묶음: `GROUP_GAP_MS`(5분) 제거 → `sameMinute`(`floor(ms / 60_000)` 비교) + 같은 보낸 사람(커플방은 `sender.id`까지). `startsGroup`이면
  아바타(36px, 위 정렬)·이름(1인 방도), `endsGroup`이면 시간·넓은 아래 여백. `MessageRow`의 `showAvatarAndTime`/`senderLabel` 대신
  `startsGroup`/`endsGroup`/`onOpenProfile`.
- 헤더: `headerTitleAlign: 'center'`, `Pressable` 두 줄(`chatDisplayName` + 다르면 `legalName`). `headerRight`는 검색 + `Ellipsis` — ⋯ 메뉴는
  네이티브 헤더 밖이라 화면 본문 위에 `absoluteFill` 배경(누르면 닫힘) + 절대 위치 메뉴로 그림.
- 새 라우트 `chat-profile/[actorId]`(`presentation: 'modal'`, 헤더 없음, `?memberId=`면 커플방 멤버). `useActor` 캐시를 그대로 씀(추가 API 없음).
  사진 확대는 `media-viewer`에 `actorId` 없이 넘겨 단일 이미지로.
- 구독 전 화면(`actor/[id]`, `subscribe/[actorId]`, `subscribe/bundle/[bundleId]`)의 `MembershipBenefits name`은 `legalName`.

## 기본 프로필 이미지·대화방 사진 시작값 (2026-10-02)

- 앱 `components/ui/person-figure.tsx`(`react-native-svg`, viewBox 100, `xMidYMax meet`) — 바탕 `tintSoft`, 실루엣 새 토큰 `avatarFigure`
  (light `#FFFFFF`, dark `rgba(124,140,255,0.45)`). `Avatar`는 사진이 없으면 이걸 원으로 잘라 씀 → `name` prop 제거(호출부 전부 정리).
  `AdminAvatar`도 기본은 실루엣, `org`(소속사 로고)만 이름 첫 글자. 배우 찾기 사진 카드는 Cloud 바탕 위쪽에 `Avatar`(아래 이름 그림자 피해서).
- 서버 `src/actors/profile-images.ts` `withFirstOfficialAsChat` — `ActorsService.updateImages` 시작에서 변경을 보정: 공식 사진이 처음 생기고
  (`officialProfileImageUrl === null`) 대화방 사진도 비어 있고 같은 요청에서 대화방 사진을 안 정했으면 `chat = official`. 같은 키를 두 칸이 가리켜도
  기존 `stillUsed` 검사 때문에 한쪽을 바꿀 때 파일이 지워지지 않음. 스키마 변경 없음(대화방 사진 null = 기본 이미지).

## 둘러보기 개편·아티스트 용어 (2026-10-02)

- 스키마: `enum ArtistGender { FEMALE MALE }`, `Actor.gender ArtistGender?`(null = 지정 안 함, 커플방은 항상 null — `AdminActorsService.update`가
  COUPLE이면 gender를 무시). `LIST_SELECT`에 `gender` 추가.
- `GET /actors`: `kind`에 `ALL`(1인+커플, 새로 온 줄·검색), `gender=FEMALE|MALE`. `sort=trending`은 서버에 남아 있지만 앱은 안 씀.
- 앱 `useActors`는 객체 인자(`{ query, agencyId, sort, kind, gender, enabled }`)로 바뀜. 둘러보기는 `DiscoverView` 상태(home/new/female/male/couple/agency)
  하나로 홈 줄들과 "전체 보기" 목록을 같은 FlatList에서 전환(새 라우트 없음). "새로 온"은 서버 `sort=new` 결과를 앱에서 30일(`NEW_WINDOW_MS`)로 거름.
- 운영자: `GENDER_OPTIONS`(admin-ui), 등록 화면은 칩 선택, 상세 화면은 누르면 바로 PATCH.
- 용어 일괄 치환: 주석이 아닌 줄의 문자열만(`배우`/`스타`(스타일·스타트 제외)/`俳優`/`スター`(スタート 제외)/`นักแสดง`/`演员`/`明星` 등, 영어는 서버 문구
  파일의 `en` 블록에서만 단어 경계로). 식별자·라우트(`/actor/[id]`)·API 이름은 그대로.

## 해지 예정(`willRenew`)·지난 구독 (2026-10-02)

- `Purchase.willRenew Boolean @default(true)`. 바뀌는 곳: `StoreEvent` `RENEWAL { originalTransactionId, willRenew }`(애플 `DID_CHANGE_RENEWAL_STATUS` 서브타입,
  구글 type 3) → `applyStoreEvent`가 값만 바꾸고 방은 그대로. 그리고 `StoreTransaction.willRenew`(애플 알림의 `signedRenewalInfo.autoRenewStatus`,
  구글 API `autoRenewing`)가 있으면 `upsertStorePurchase`가 같이 기록 — 앱의 영수증 확인엔 이 정보가 없어서 건드리지 않음(undefined면 그대로).
  구글 7 RESTARTED는 PAID로 다시 받으며 `autoRenewing: true`로 되돌아감.
- `endsAtOf(purchases)`: 방을 여는 구매가 전부 `willRenew=false`이고 `iapExpiresAt`이 있으면 그 최댓값, 아니면 null → `listMine`의 `endsAt`.
- `GET /me/subscriptions/past` → `listPast`: `Subscription.cancelledAt != null`(방 이용권 기준 — 재구독하면 같은 행이 다시 열려서 목록에서 빠짐),
  `cancelledAt desc` 50개, `roomRetired`면 제외, 공식 이름·`official ?? chat` 사진만.


## 베트남어 추가 (2026-10-02)

- 언어 목록 `SUPPORTED_LANGUAGES`(app `src/i18n/languages.ts`)·`SUPPORTED_LOCALES`(backend `common/i18n/locales.ts`)에 `vi`. 백엔드는
  `Record<SupportedLocale, …>` 타입이라 빠진 곳을 tsc가 다 잡음: 오류 문구 105개(`error-messages.ts`, 제재 사유·`vi-VN` 날짜 형식 포함),
  푸시(`push-messages.ts`), 보호자 동의(`consent-texts.ts`, 국가 `VN` → vi), 약관·고객센터 페이지 제목(`legal-*.ts`), 번역 대상 이름.
- 앱: `src/i18n/locales/vi.json`(en.json과 키·`{{…}}` 자리 일치 확인), iOS 권한 문구 `app/locales/vi.json` + `app.config.ts` `locales.vi`,
  운영자 통계 언어 이름. 글꼴은 Pretendard가 베트남어 성조 글자를 전부 포함해서 그대로(fontTools로 확인).
- "번역 보기" 표시(`utils/detect-script.ts`): 베트남어는 라틴 문자라 영어와 구분이 안 돼서 베트남어 전용 글자(ă·đ·ơ·ư, U+1EA0–1EF9)가
  있으면 `vietnamese`로 봄. 성조 없이 쓴 베트남어는 latin(영어와 같음) 취급.
- 언어 선택은 기기 언어(`getDeviceLanguage`) → 없으면 en, 사용자가 프로필에서 바꿈. 서버는 Accept-Language·`User.locale`.
- **2026-10-04**: RNFirebase 26은 기본이 SPM이라 `useFrameworks: 'static'`과 같이 쓰면 pod install이 막힘 → `@react-native-firebase/app`
  플러그인 옵션 `ios.disableSPM: true`(Podfile `$RNFirebaseDisableSPM = true`)로 CocoaPods 사용.

## 스페인어·포르투갈어(브라질) 추가 (2026-10-20)

- 코드 `es`, `pt-BR`. app `SUPPORTED_LANGUAGES`·backend `SUPPORTED_LOCALES` 둘 다 9개. 기기 언어 `pt`(pt-PT 포함)는 `getDeviceLanguage`에서,
  Accept-Language `pt-*`는 `matchAcceptLanguage`에서 `pt-BR`로. `es-*`는 언어 코드만 보는 기존 로직 그대로 `es`.
- 백엔드는 `Record<SupportedLocale, …>`라 tsc가 빠진 곳을 다 잡음: 오류 문구 121개(main의 예약 오픈·연결 링크 오류 포함) + 제재 사유·`INTL_LOCALE`(`es-ES`/`pt-BR`), 푸시, 보호자 동의
  (`LOCALE_BY_COUNTRY` ES·MX·AR·CO·CL·PE → es, BR·PT → pt-BR), FAQ, 약관 제목·초안 안내, 고객센터·사업자 정보 페이지, 번역 대상 이름
  (`Spanish`, `Brazilian Portuguese`). 번역 시스템 프롬프트의 웃음 표현 예시에 jajaja·kkkk/rsrs 추가(프롬프트 캐시는 한 번 새로 만들어짐).
- 앱: `src/i18n/locales/{es,pt-BR}.json`(ko.json과 키·`{{…}}` 일치 확인), iOS 권한 `app/locales/{es,pt-BR}.json` + `app.config.ts` `locales`,
  운영자 통계 언어 이름·데모 코드 링크 언어. 글꼴은 Latin-1 범위라 Pretendard 그대로.
- `needsTranslation`(`utils/detect-script.ts`): 앱 언어가 es/pt면 라틴 글을 `LATIN_LANGUAGE_MARKERS`(글자 ñ¿¡ / ãõç + 자주 쓰는 낱말 Set)로 한 번 더
  봄 — 표시가 없으면 true. Hermes 호환 때문에 정규식 lookbehind·`\p{L}` 대신 `split(/[^a-zà-ÿ]+/)` 후 Set 조회. 오판하면 같은 언어 번역이
  요청되지만 서버는 "이미 대상 언어면 그대로" 돌려주고 메시지×언어당 한 번만 저장이라 비용 영향은 작음.
- 데모 시드(`seedStatsCrowd`)는 안 건드림(난수 순서가 바뀌면 통계 데모 숫자가 다 달라짐).

## 결제 고지·첫 답장 동의·사업자 정보 (2026-10-12)

- 결제 고지: `app/src/components/purchase-disclosure.tsx`(구독·묶음 구독 화면 공용). 스토어 이름은 `Platform.OS`로(웹은 "App Store·Google Play").
  문구는 `subscribeFlow.autoRenew({{store}})`·`refundNote`·`messageNote`·`bundleNote`, 링크는 `/terms`·`/privacy`.
- 첫 답장 동의: `User.replyRulesAcceptedAt`(마이그레이션 `20261012000000_reply_rules_consent`). `GET /me/onboarding-status`가
  `needsReplyRules`를 같이 주고(온보딩 단계로는 안 씀), `POST /me/reply-rules-agreement`가 처음 한 번만 시각을 남김(`updateMany ... where null`).
  앱 채팅방 `handleSend`가 보내기 전에 `confirm()`(웹은 `window.confirm`) → 동의 저장 → 전송. 서버는 답장을 막지 않음(앱 게이트) —
  필요해지면 `MessagesService` 답장 전송에서 막으면 됨.
- 사업자 정보: `backend/src/legal/business-info.ts` — `BUSINESS_NAME`·`_REPRESENTATIVE`·`_ADDRESS`·`_PHONE`·`_REGISTRATION_NUMBER`·
  `_MAIL_ORDER_NUMBER` + `SUPPORT_EMAIL`. 상호가 없으면 `null`. 공개 `GET /legal/business-info`(JSON — `legal/:doc`보다 먼저 선언해야 함),
  `/legal/:doc`·`/support` HTML 아래, 앱 마이페이지 아래(`useBusinessInfo`). 운영 서버 켤 때 비어 있으면 경고(`env-check`).
- 약관 버전: 서버 `CURRENT_TERMS_VERSION`·앱 `TERMS_VERSION` = `2026-10-12`, 공개 문서 `LEGAL_VERSION` = `2026-10-12-draft`.

## FAQ·공지사항·환영/생일 메시지·캡처 경고 (2026-10-12)

- **FAQ**: `backend/src/legal/faq-texts.ts`(`FAQ: Record<SupportedLocale, FaqSection[]>`) — 공개 `GET /faq`(HTML, `faqPage` in
  `legal-page.ts`, `/support`에서 링크)와 `GET /faq/items?lang=`(JSON, 앱 `useFaq`). `faq-texts.spec.ts`가 언어별 섹션·문항 수가 ko와
  같은지 검사(번역 빠짐 방지). `LegalController`는 `@Public()`이라 로그인 전에도 됨.
- **공지사항**: `Notice`(title/body/pinned/createdById), `src/notices/`. `GET /notices`(로그인한 누구나, pinned desc → createdAt desc,
  100개), `POST|PATCH|DELETE /admin/notices[/:id]`(ADMIN, 감사 로그 `NOTICE_CREATE|UPDATE|DELETE`, targetType `NOTICE`). 앱
  `app/src/app/notices.tsx`·`admin/notices.tsx`.
- **환영 메시지**: `Actor.welcomeMessage`. `GET /actors/:id/messages/extras`(`GreetingsService.extrasForFan`) → `{welcome: {body,
  createdAt: subscription.startedAt} | null, birthdays: BirthdayGreeting[](이번 구독 시작 이후)}`, `{{name}}`은 서버가 채움. 앱 채팅방은
  `useChatExtras`를 받아 `ChatItem.extra`로 목록에 합치고 createdAt 내림차순 정렬 — 아직 안 불러온 예전 구간(hasNextPage && 가장 오래된
  로드 메시지보다 이전)에 속하는 건 그 구간을 불러올 때까지 숨김. extra 말풍선은 번역·신고 없음, 묶음(sameSender)에서 제외.
  Message 행이 아니라서 미발송 환불(`IdleRefund`)·답장 대상·검색·통계에 영향 없음.
- **생일 축하**: `User.birthdayGreetingsEnabled`(기본 false, `PATCH /auth/me/birthday-greetings`), `Actor.birthdayMessage`,
  `BirthdayGreeting @@unique([userId, actorId, year])`. `GreetingsService.scheduled` — `@Cron('0 9 * * *', Asia/Bangkok)`,
  `BIRTHDAY_GREETINGS_ENABLED=false`로 끔. `birthdayToday(now)`(`messages/birthday.ts`)가 방콕 날짜와 평년 2/28이면 [28, 29]를 주고,
  `$queryRaw`로 `EXTRACT(MONTH/DAY FROM birthDate)` 매칭. 유일 제약 덕분에 서버가 여러 대이거나 다시 돌려도 (팬, 방, 연도)당 한 번 —
  create가 실패하면 푸시도 건너뜀. 푸시 data `{type:'birthday', actorId}`(채팅방으로 열림), 문구 `pushStrings().birthdayTitle/Body`.
  `getMe`는 `birthDate` 대신 `hasBirthDate`만 내려줌. 편집은 `GET|PUT /actors/:id/messages/greetings`(ACTOR·ADMIN,
  `ensureIsActorSelf` — CP방이면 멤버 누구나), 빈 문자열 = 끔. 앱은 스튜디오 "내 프로필"의 `GreetingsForm`.
- **캡처 경고**: `expo-screen-capture@~57.0.2`(`npx expo install`이 프록시에 막혀 `bundledNativeModules.json` 버전으로 직접 설치).
  `useScreenshotWarning(enabled)`(`.web.ts`는 no-op) — `useScreenshotListener` + Alert 하나만. 채팅방(구독 중일 때)·media-viewer
  (`actorId`가 있을 때 = 팬 채팅방에서 연 것). 라이브러리 매니페스트가 `DETECT_SCREEN_CAPTURE`(API 34+, 일반 권한)와
  `READ_MEDIA_IMAGES`(33)·`READ_EXTERNAL_STORAGE`(≤32)를 넣는데, 뒤의 둘은 expo-media-library가 이미 넣고 있어서 새로 늘어나는 권한은
  사실상 `DETECT_SCREEN_CAPTURE`뿐. 13 이하에서 감지를 위해 런타임 권한을 요청하지는 않음.
- e2e(`app/e2e/run.mjs`)에 "구독 직후 환영 메시지" 단계 추가 — 테스트 동안만 caramel의 환영 메시지를 바꾸고 끝나면 되돌림.

## 실기기 피드백 반영 (2026-10-12)

- **스키마**(`20261012020000_device_feedback_profile_notify`): `User.profileImageUrl`(저장소 키 `users/<id>/profile/`, `userProfileImagePrefix`)·
  `statusMessage`·`notifyArtistMessages`(기본 true)·`notifyIdleAlerts`(기본 true), `Message.deletedByStaffId`.
- **`GET /auth/me`** 추가 필드: `email`, `loginProviders`(AuthIdentity.provider, createdAt 순 중복 제거), `agencyName`, `profileImageUrl`(서명 URL),
  `statusMessage`, `notify*`. 새 API: `POST /auth/me/profile-image/upload`(업로드 티켓), `PATCH /auth/me/profile {statusMessage?, profileImageKey?}`
  (60자 `STATUS_MESSAGE_MAX_LENGTH`, Cc/Cf 금지, 금칙어 → `STATUS_MESSAGE_TOO_LONG|INAPPROPRIATE`, 바뀐 이전 사진은 `deleteQuietly`),
  `PATCH /auth/me/notification-settings`, `PATCH /admin/users/:id/clear-profile`(감사 `USER_PROFILE_CLEAR`). 탈퇴 시 사진·상태메시지 null.
  `UploadCleanupService`가 `users/` prefix와 `User.profileImageUrl`도 봄. `AuthService`가 `MediaService`를 주입받음(StorageModule 전역).
- **팬 답장 목록**(`listReplies`) `fanUser`에 `profileImageUrl`(키별 한 번만 서명)·`statusMessage`.
- **푸시 설정 필터**: `PushService.sendToUsers(..., setting?)`·`notifyActorStaff(..., setting?)` — `PushSetting = 'notifyArtistMessages' | 'notifyIdleAlerts'`이면
  기기 조회 where에 `user.<setting> = true`. 아티스트 메시지·스토리의 소속사 알림은 `notifyArtistMessages`, 장기 미발송 알림(아티스트·소속사)은
  `notifyIdleAlerts`, 환불 기준 경고는 필터 없음. FCM 실패 로그에 오류 코드별 개수(`messaging/third-party-auth-error×1` 등).
- **소속사 대신 삭제**: `DELETE /actors/:actorId/messages/:id`에 `AGENCY_STAFF` 허용 — `MessagesService.deleteBroadcast`가 요청자 역할을 보고
  직원이면 `ensureCanViewActor`(현재 소속사 기준), 아니면 기존 `ensureIsActorSelf`. 직원이면 `deletedByStaffId` 기록. 팬 쪽은 `deletedAt`만 봐서 그대로 사라짐.
  스튜디오 목록은 `deletedByAdmin || deletedByStaffId`인 지운 메시지를 이유와 함께 보여 줌.
- **소속사 대시보드**: `GET /actors/mine/dashboard`(AGENCY_STAFF·ADMIN, `mine/...`는 `:id`보다 먼저) — `findMine` 결과 + groupBy 4번
  (활성 구독, 최근 30일 `SubscriptionEvent` STARTED/CANCELLED, 보낸 아티스트 메시지(지운 것 제외), 팬 답장). 순위 정렬은 앱(`console/dashboard.tsx`).
- **검색**: `ActorsService.findAll`의 q가 `chatDisplayName`도 봄(pg_trgm 색인은 legalName만 — 규모상 문제없음, 커지면 색인 추가).
- **앱**
  - 표시 통화 `app/src/utils/price.ts`: `formatPrice(thbCents)`(예전 `formatPrice(t, cents)`, i18n `price.*` 키 삭제) — expo-localization
    `currencyCode` → `regionCode` → 언어 순으로 통화, `THB_RATE` 참고 환율·`ROUND_STEP` 반올림, THB 아니면 "≈ ". 결제 화면은
    `useStorePurchase().displayPrice`(expo-iap `fetchProducts({skus, type:'subs'})` 후 `subscriptions[].displayPrice`) 우선.
  - 화면 모드 `lib/theme-preference.ts`(useSyncExternalStore + `preference-storage` 키 `toffee_theme_override`, 네이티브는 `Appearance.setColorScheme`),
    `hooks/use-color-scheme(.web).ts`가 우선 적용, `_layout`·스플래시도 앱 훅 사용. 화면 `settings/theme.tsx`.
  - 최근 로그인 `lib/last-login.ts`(키 `toffee_last_login_provider`) — `login.tsx` 소셜 성공·`oauth/[provider].tsx` 성공 때 저장,
    `SocialButton recentLabel`·`RecentBadge`(웹 구글 공식 버튼 자리 포함).
  - 설정: 팬 `settings/profile.tsx`(사진·상태메시지), 아티스트·소속사 `settings/staff.tsx`, `settings/notifications.tsx`는 역할이 ACTOR/AGENCY_STAFF면
    `StaffAlerts`. `WideShell`: 소속사 이름(`me.agencyName`), 메뉴에 대시보드·설정, 소속사·운영자면 `/blocks`·`/settings`에서도 넓은 배치 유지.
    `blocks/[actorId]`는 headerLeft를 항상 그림(기록이 없으면 콘솔/스튜디오로 replace).
  - 콘솔 모니터링 `console/[actorId].tsx`: `useStudioMessages`(같은 `actor-broadcasts` 키, `replyCount`) + 스토리를 합쳐 inverted 목록,
    `MonitorBubble`(MediaTile·VoiceMessage·QuoteBlock, 시간 옆, 삭제 `useDeleteBroadcast` + confirm), 답장 탭은 `useActorReplies(actorId, messageId?)`
    (`?messageId=` 필터, 10초 폴링/실시간). `useActorBroadcasts`는 삭제.
  - 말풍선 시간 옆: 팬 채팅 `bubbleLine`(row / row-reverse, bubble `flexShrink:1`), 스튜디오 `MyMessage`는 `row-reverse`로 날짜·시간 두 줄.
    "기다리는 중" 줄은 `isLatest`(inverted index 0)일 때만.
  - `QuoteBlock tone='dark'` 글자색 `theme.text`, 테두리 `theme.tint`(예전 `#3A3D4A` 고정).
  - 업로드 실패는 `ApiError.message`(서버 번역 문구) 표시, 소셜 로그인 실패는 `Sentry.captureException` + 테스트 빌드(`__DEV__`/
    `EXPO_PUBLIC_ENABLE_DEV_LOGIN`)에서만 SDK `code · message`. 앱 아이콘 숫자: `AuthProvider`가 USER가 아니면·로그아웃 때 `setAppBadgeCount(0)`.
  - 음성: 스튜디오 `voicePanel` 상태 — 마이크는 패널만 열고, 패널의 녹음 시작/정지, 녹음 후 `VoiceMessage`(로컬 uri)로 미리 듣기·다시 녹음·취소.
- **데모 이미지**: `app/public/demo/*.jpg`(2026-10-13부터 **AI로 만든 실사풍 가상 인물** — 사용자가 이미지 생성 AI로 만들어 준 8장을 공식 600×800·대화방 400×400으로 잘라 넣음, 실존 인물 아님. 그 전엔 SVG 일러스트) — 웹 데모(Pages)가 `/demo/...`로 서비스.
  시드는 `DEMO_ASSET_BASE_URL`(기본 `https://demo.toffeechat.app/demo`). 가상 아티스트 4명(`DEMO_IDS.macaron|jellybean|cookie|choco`, id 14~17)·
  소속사 `sweetAgency`(id 3) 추가, 구독 없이 아티스트 메시지 2개씩.
- **메일**: `eas.json` production에 `EXPO_PUBLIC_SUPPORT_EMAIL=support@toffeechat.app`, `.env.example` `SUPPORT_EMAIL` 예시값, 개인정보처리방침
  8항 연락처 `privacy@toffeechat.app`(문구만 — 약관 버전은 안 올림).

## 채팅방 읽음 줄·새 메시지 미리보기·인앱 진동 (2026-10-13)

- **읽음 줄**: 새 API 없이 `GET /me/subscriptions`가 이미 주던 `Subscription.lastReadAt`을 앱 타입에 추가해서 씀. `listForFan`이 채팅방 조회 때
  `lastReadAt`을 지금으로 바꾸므로(응답은 안 기다림) 화면을 연 순간의 값을 렌더 중 한 번만 고정(`readMarker`, effect 안 setState는 린트 금지라
  렌더 중 조정 패턴). 화면을 연 뒤 받은 구독 목록의 값이 `openedAt - 2s`보다 늦으면 이미 갱신된 값이라 버림(알림으로 바로 들어온 경우 경쟁).
  `firstUnreadId` = 경계보다 최신인 것 중 가장 오래된 아티스트 메시지 — 불러온 페이지 전체가 경계보다 최신이면(50개 넘게 안 읽음) 표시 안 함
  (경계를 찾으려고 이전 페이지를 더 받지 않음). index ≥ 4면 처음 열 때 `scrollToIndex(viewPosition 0.5)`, `focus`(푸시)가 있으면 안 함.
- **미리보기**: 기존 `unseen`(위로 올린 순간의 최신 id 기준 새로 온 개수) 그대로, `messages.slice(0, unseen)` 중 최신 아티스트 메시지를 카드로.
  누르면 예전처럼 `scrollToOffset(0)`. 문구는 `chat.newMessagesShort`·`chat.readMarker`(7개 언어), 미디어는 인박스 `inbox.sent*` 재사용.
- **진동**: `expo-haptics`(~57.0.3, 네이티브 모듈 → 새 빌드 필요) — `InAppBanner`가 배너를 띄울 때만 `notificationAsync(Success)`(웹 제외).
  안드로이드 채널 `messages`에 `enableVibrate`·`vibrationPattern` — 채널 설정은 처음 만들 때 고정이라 이미 설치된 기기는 앱을 지웠다 깔거나
  채널 id를 바꿔야 반영(아직 안드로이드 사용자 없음).
- 데모 시드: fan1 캐러멜 구독 `lastReadAt = 2.5일 전`(읽음 줄 확인용, 한 번 열면 지금으로 바뀌니 다시 보려면 데모 초기화).

## 시작 점검: 저장소 값 모양 (2026-10-13)

데모 R2 연결 때 `STORAGE_ENDPOINT`가 주소 형식이 아니어서(호스팅 변수 칸에 따옴표·공백 등) 서버는 정상으로 켜지고 첫 업로드에서야
`TypeError: Invalid URL`(S3 클라이언트 endpoint 파싱, 앱엔 INTERNAL "일시적인 오류")이 났음. `checkEnv`에 경고 추가: `STORAGE_*` 값 앞뒤 공백·따옴표·
`<…>`(예시 그대로), `STORAGE_ENDPOINT`가 http(s) URL이 아님. 값을 자동으로 다듬지는 않음(어디가 틀렸는지 보이게).

## 여러 장 보내기·사진 격자·환영/생일 필수 (2026-10-13)

- **여러 장**: 스키마 변경 없음. 스튜디오가 `allowsMultipleSelection`(최대 10, `orderedSelection`)으로 고르고 `useStudioSend`를 순서대로
  `mutateAsync` — 앞쪽은 `silent: true`, 마지막 사진·영상은 `batchCount: N`(글이 있으면 사진은 전부 silent, 글 메시지가 일반 알림).
  `SendBroadcastDto.silent`/`batchCount(2~10)`: silent면 메시지 저장·실시간·`lastArtistMessageAt`까지만 하고 팬·소속사 푸시를 건너뜀,
  batchCount면 미리보기 `pushStrings.mediaBatch(n)`. 중간 실패 시 거기서 멈추고 못 보낸 것만 트레이에 남김(이미 보낸 건 그대로).
- **격자**: `app/src/utils/chat-album.ts` `groupAlbumRows` — 팬 채팅 FlatList `data`를 메시지 → 줄(`album?: ChatMessage[]`, 시간순)로 바꿈.
  조건: 아티스트·글 없음·인용 없음·환영/생일 아님·PHOTO/VIDEO·같은 보낸 사람(CP)·같은 분·최대 10. 줄 key는 `album-<가장 오래된 id>`(새 사진이 붙어도
  안정). 알림·검색 이동·읽음 줄·강조는 `rowHas(row, id)`로 줄 안 메시지까지 찾음. 격자 칸은 `MediaTile size`, 누르면 기존 전체 화면(방 전체 넘겨보기).
- **환영/생일 필수**: `UpdateGreetingsDto` 두 필드 필수 + `@Matches(/\S/)`, `sendBroadcast`가 `GREETINGS_REQUIRED`(400) — 앱 스튜디오는
  `useGreetings`가 비어 있으면 보내기 화면 대신 `GreetingsForm`(공용 `components/greetings-form.tsx`, 프로필과 같은 양식). 데모 시드 아티스트·CP 모두
  `DEMO_GREETINGS`. e2e는 둘 다 넣고 끝나면 원래 값(없으면 기본 문구)으로.

## 아이폰 대화 알림(Communication Notifications) (2026-10-13)

- 서버: `buildPushMessages`가 APNs에 항상 `mutable-content: 1`. `sendBroadcast`의 팬 알림 data(`fanPushData`)에 `senderName`(대화방 이름)·
  `senderImage`(`resolveImageUrl(chatProfileImageUrl)` — 저장소 키면 2시간 서명 URL). 인용 답장 알림도 같은 data. 소속사·생일 알림엔 안 넣음(제목 유지).
- 앱: `app/plugins/with-notification-service.js`(Expo 설정 플러그인, prebuild 때) — entitlement `com.apple.developer.usernotifications.communication`,
  Info.plist `NSUserActivityTypes: [INSendMessageIntent]`, Xcode 타깃 `ToffeeNotificationService`(app_extension, 번들 ID `<앱>.NotificationService`, iOS 15.1,
  `APPLICATION_EXTENSION_API_ONLY`), 앱 타깃의 "Embed Foundation Extensions" 단계를 스크립트 단계들보다 앞으로(순환 의존 오류 방지).
  확장 코드 `plugins/notification-service/NotificationService.swift`: userInfo의 senderName·senderImage → 사진 받기(8초) → `INPerson`/`INSendMessageIntent`
  (conversationIdentifier = actorId) → `interaction.donate` → `content.updating(from:)`. 실패·시간 초과면 원래 content.
- EAS: `app.config.ts` `extra.eas.build.experimental.ios.appExtensions`에 같은 타깃·번들 ID(확장용 프로비저닝 프로파일). 확장은 Pods를 안 씀.
- 이 환경(리눅스)에선 `expo prebuild -p ios --no-install`으로 pbxproj·entitlements·Info.plist까지만 확인 — Swift 컴파일·서명은 EAS 빌드에서.
- 안드로이드는 FCM notification 메시지가 큰 아이콘(largeIcon)을 못 받아서, 하려면 data 메시지 + 앱이 직접 그리기(notifee 등) — 테스트 기기 생기면.

## 토피룸·회수·배경 사진·운영자 입장 코드 (2026-10-14)

- **회수(retract)**: 스키마 변경 없이 기존 `Message.deletedAt`·`deletedByAdmin`·`deletedByStaffId`로 구분.
  - 스타 메시지: 본인 회수 = `deletedAt`만, 소속사 = `deletedByStaffId`, 운영자 = `deletedByAdmin`. `listForFan`은
    `senderType ARTIST AND (deletedAt IS NULL OR (deletedByAdmin=false AND deletedByStaffId IS NULL))` + 내 답장(회수 포함)을 가져와
    회수된 건 `asRetracted()`로 내용·미디어·인용을 비우고 `retracted: true`.
  - 팬 답장: 예전엔 팬 메시지에 `deletedAt`이 없었음 → `DELETE /actors/:id/messages/:messageId`를 `Role.USER`도 쓰게 하고 서비스에서 역할로 분기
    (`retractReply` — 자기 답장만, 아니면 404). `replyTarget`의 사용 개수는 `deletedAt`과 무관하게 세서 하루 답장 개수가 안 돌아옴. `listReplies`도
    `asRetracted`, `recentReplyPreviews`(답장 줄)는 원래 `deletedAt: null`이라 빠짐. 인용(`toQuote`)은 `replyTo.deletedAt`이면 `hidden + retracted`.
  - 실시간: 둘 다 `message-removed`(앱은 팬 채팅·답장·스튜디오·`my-actors` 무효화). 인박스 미리보기·검색·모아보기는 원래 `deletedAt: null`이라 회수 제외.
- **앱 공통 컴포넌트**: `day-divider.tsx`(날짜 구분선 + `sameDay`), `message-menu.tsx`(길게 누르기 메뉴), `toast.tsx`(`showToast`, 루트에 `ToastHost`),
  `lib/copy-text.ts`, `header-back.tsx`(루트 Stack `headerLeft` — `canGoBack`이 없으면 웹에서만 `homeFor(role)`로 replace, 그 화면이 홈이면 숨김),
  `room-list-row.tsx`(스튜디오·소속사 토피룸 목록), `chat-background.tsx`. `SideTime`은 시간만.
- **아티스트 탭**: `app/studio/index.tsx` → `app/studio/(tabs)/{_layout,index,settings}.tsx`, 루트 Stack은 `studio/(tabs)` headerShown false.
  `settings`는 `settings/staff` 재사용(스튜디오 프로필의 설정·로그아웃 버튼은 뺌).
- **`/actors/mine`**: `lastMessage`(방별 최신 스타 메시지, `distinct actorId` + `orderBy [actorId, createdAt desc]`) 추가.
- **배경 사진**: `Actor.chatBackgroundUrl`(마이그레이션 `20261014120000_actor_chat_background`), `LIST_SELECT`·`withImageUrls`에 포함(서명 URL),
  `PATCH /actors/:id/chat-background`(권한·업로드 자리는 대화방 사진과 같음 — `chat-profile-image/upload`로 올리고 키만 다르게 저장, 이전 파일은 다른 칸에서 안 쓰면 삭제).
  앱 `ChatPhotoEditor target="background"`.
- **CP방 인사**: `GreetingsService.updateSettings`가 COUPLE이면 `birthdayMessage`를 null로 저장, SOLO는 비어 있으면 `GREETINGS_REQUIRED`.
  `sendBroadcast` 게이트도 COUPLE은 환영만, 생일 크론은 `actor.kind = SOLO`만.
- **소속사 푸시**: `notifyActorStaff` 제목 = `chatDisplayName`, 본문 = 팬과 같은 `preview()`(원문, 치환 없음), data에 `senderName`·`senderImage`(iOS 알림 확장이
  대화 알림으로). `staffNewMessageTitle` 문구 삭제. 웹 배너(`console-alerts.ts`)는 SSE에 본문이 없어 `/actors/mine`을 `fetchQuery`해서 `lastMessage`로.
- **운영자 입장 코드**: `AuthService.devLogin` — 요청 `role === ADMIN`이거나 기존 계정이 ADMIN이면 `DEV_LOGIN_ADMIN_CODE`와 비교(설정 안 했으면 거절),
  아니면 `DEV_LOGIN_CODE`. `DEV_LOGIN_CODE`가 비어 있는 로컬은 둘 다 통과. env 점검에 경고 추가.

## 소속사 대시보드·기록·웹 알림·정산 토피 몫 (2026-10-13)

- **통계 API**: `backend/src/actors/agency-stats.service.ts`(`AgencyStatsService`). `GET /actors/mine/dashboard?days=7|30|90&kind=ALL|SOLO|COUPLE`,
  `GET /actors/:id/stats?days=`(기존 응답 필드 `subscriberCount`·`lastBroadcastAt` 유지 + 확장). 기간 = 태국 날짜 기준 오늘 포함 N일, 비교 = 바로 앞 N일.
  `activity()`가 SubscriptionEvent·Message를 `actorId, kind, 태국 날짜`로 raw SQL group by(앞 기간 시작부터 한 번에) → 방별·일별·합계·앞 기간으로 나눔.
  메시지는 지운 아티스트 메시지 제외, 팬 답장은 전부. `audience()`는 구독 중(`cancelledAt IS NULL`)·탈퇴 안 한 팬의 `countryCode`/`locale`을
  `count(DISTINCT u.id)`. `groupSmall()`이 `STATS_MIN_GROUP_SIZE`(기본 5) 미만 묶음을 `other`로. 태국 날짜 도우미는 `common/utils/stats-time.ts`로 빼서
  운영자 통계와 같이 씀. 순위 정렬은 앱(`app/src/utils/dashboard-rank.ts`, 단위 테스트).
- **기록 API**: `agency-records.service.ts` `GET /actors/mine/records?actorId=` — 볼 수 있는 방(`findMine`)의 `ActorFanBlock`(+ 계기 메시지),
  `Report`(신고자 역할이 ACTOR/AGENCY_STAFF인 것만), 지운 ARTIST 메시지, 각 최근 200건. 행위자는 역할 + `byMe`만.
  스키마: `ActorFanBlock.messageId`(FK → Message, SetNull) — `POST /actors/:id/blocks`에 `messageId`(선택)를 주면 그 방·그 팬의 메시지일 때만 저장.
  마이그레이션 `20261013010000_block_trigger_message`.
- **정산**: `withoutPlatformShare(report)`(settlements.service) — 컨트롤러가 소속사 직원(`scopeFor`에 agencyId)이면 응답에서 `platformCents`를 뺌,
  CSV는 `toCsv(report, detail, includePlatform=false)`로 열 자체를 뺌. 앱은 `totals.platformCents === undefined`면 카드·열을 숨김.
- **앱 라우팅**: `app/src/app/console/(tabs)/`(index=대시보드, artists, records, settings — settings는 `settings/staff` 재사용) + 스택 위 `console/[actorId]`,
  `console/ranking`, `console/settlements`. 넓은 PC 화면은 탭 줄을 숨기고 `WideShell` 왼쪽 메뉴(`activeConsoleItem`이 선택 표시 결정).
  예전 `/console/dashboard` 주소는 없어짐(`/console`이 대시보드).
- **그래프 부품**: `components/console-charts.tsx`(Panel·SegmentedPills·DeltaBadge·Sparkline·KpiCard·TrendChart·RankCard·DistributionBars,
  react-native-svg), 화면 구역은 `components/console-stats.tsx`. TrendChart는 투명 판에서 responder(터치)·`onPointerMove`(웹 마우스)로 날짜를 고름.
  색은 테마 `chart1`·`chart2`만(brand-guide "그래프 색").
- **웹 새 메시지 알림**: `lib/realtime.ts`에 `onRealtimeEvent` 구독 추가 → `lib/console-alerts.ts` `useConsoleWebAlerts()`(SessionEffects)가
  웹·AGENCY_STAFF·`notifyArtistMessages !== false`일 때 `artist-message`마다 모듈 상태 카운트 + `showInAppBanner` + `document.title` 앞 "(N)".
  `/console/<id>`로 가면 그 방 카운트 삭제. 새로고침하면 카운트는 사라짐(서버 저장 안 함).
- **데모 시드**: `seedStatsCrowd()` — 고정 난수로 가상 팬 48명(id `demoId(200+i)`, 이메일 없음)·구독·SubscriptionEvent·팬 답장, 기록 예시 3건.

## 접속 기록 `AccessLog` (2026-10-14)

- `src/access-log/` — `AccessLogService.recordLogin()`(auth.controller의 모든 로그인 경로가 `signIn()`을 거쳐 호출, 실패해도 로그인은
  진행)과 `touchVisit()`(JwtStrategy `validate`에서 매 요청, `passReqToCallback: true`). `touchVisit`은 `lastActiveAt`이 한 시간 넘게
  지났을 때만 `updateMany({ where: { id, lastActiveAt: null | < 1시간 전 } })` → count 1일 때만 VISIT insert — 동시 요청 경합에도 한 줄.
  로그인 때 `lastActiveAt`도 같이 갱신해서 로그인 직후 VISIT가 중복으로 안 생김.
- 기기 정보: `client-info.ts` `clientInfoFromRequest()` — 앱(`app/src/lib/api-client.ts`)이 보내는 `X-Client-Platform`·`X-Client-Device`·
  `X-Client-OS`·`X-Client-Version`(ASCII만, 60자) + `user-agent` + `req.ip`(운영에선 `TRUST_PROXY` 필요). Device가 없으면(웹)
  `describeUserAgent()`로 "Chrome · macOS". 헤더는 클라이언트가 마음대로 보낼 수 있으니 표시용으로만 쓸 것.
- 컨트롤러에서 기기 정보가 필요하면 `@Client() client: ClientInfo` 파라미터 데코레이터.
- 보관: `ACCESS_LOG_RETENTION_DAYS = 90`, 매일 04:40(태국) `purgeOld()`. 탈퇴(`deleteAccount`)에선 지우지 않음(3개월 보관 정책),
  User가 실제로 삭제되면 cascade.
- 운영자 API: `GET /admin/users?sort=recent`(lastActiveAt desc nulls last), 목록에 `lastActiveAt` + 마지막 기기(`accessLogs take 1`),
  `GET /admin/users/:id/access-logs`(최신 200줄). ADMIN만.

## 소속사별 데모 입장 코드 `DemoAccessCode` (2026-10-19)

- 표: `DemoAccessCode`(agencyName, `code` 소문자 unique, expiresAt, revokedAt, note, firstSeenAt/lastSeenAt/visitCount 요약) +
  `DemoAccessEvent`(codeId null = 공용 코드, role `agency|artist|fan|other`, kind `LOGIN|VISIT`, newVisit, 기기 정보). User와 FK 없음 —
  `demo-seed.ts`의 deleteMany 목록에 넣지 말 것(초기화해도 보존이 요구사항).
- 로그인: `auth.controller` `dev-login` → `DemoAccessService.findLoginCode(code)`(등록 코드면 id, 만료·중지면 `DEMO_CODE_EXPIRED` 401) →
  `AuthService.devLogin(..., registeredCodeId)` — 운영자 경로(`assertAdminLoginCode`)는 그대로, 등록 코드가 아니면 `DEV_LOGIN_CODE` 확인 후
  `demoCode='common'`. `issueAccessToken(user, demoCode)`가 JWT에 `dac`를 넣음. 운영자 로그인은 `dac` 없음.
- 요청마다: `JwtStrategy.validate`에서 `dac`가 있으면 `assertActive(dac)`(코드별 1분 캐시, 운영자 수정 때 `statusCache.delete`) → 만료·중지면 401
  (앱 `onUnauthorized`가 이유를 보여 주고 로그아웃). 그다음 `touch(dac, role, 'VISIT')` — 코드·역할별 5분에 한 번만 처리(메모리).
- 새 접속 판단(`markSeen`): `updateMany({ where: { id, lastSeenAt: null | < now-30분 }, data: { lastSeenAt, visitCount+1 } })` count 1이면 새 접속
  (동시 요청 경합에도 한 번), 아니면 lastSeenAt만 갱신. 공용 코드는 DB 줄이 없어서 메모리 `commonLastSeen`. 기록 줄: LOGIN·새 접속·코드×역할 한 시간에
  한 줄. 새 접속이면 `EmailService.send(DEMO_ALERT_EMAIL, …)`(비어 있으면 로그만, 공용 코드는 안 보냄). 전부 fire-and-forget — 실패해도 요청은 그대로.
- 운영자 API(ADMIN): `GET /admin/demo-codes`(lastSeenAt desc nulls last, 역할별 횟수 = LOGIN + newVisit groupBy, `common` 요약),
  `POST`(code 비우면 `generateDemoCode()` — 0/1/i/l/o 뺀 4-4자, `^[a-z0-9-]{4,32}$`, `DEV_LOGIN_CODE`·`DEV_LOGIN_ADMIN_CODE`와 같으면 409),
  `PATCH /:id`(agencyName·expiresAt·note·revoked), `GET /:id/events`(`common` 가능, 최신 200줄). 삭제 API 없음.
- 정리: `purgeOld()` 매일 04:45(태국), `ACCESS_LOG_RETENTION_DAYS`(90일).
- **2026-10-25 화면별 알림**: `DemoAccessRoleSeen`(@@id [codeId, role], firstSeenAt/lastSeenAt/visitCount, Cascade, 마이그레이션
  `20261025130000_demo_access_role_seen`). `record()`는 `markSeen`(코드 전체 — visitCount·recentlyActive용, 그대로) 다음 `markRoleSeen`
  (findUnique → 없으면 create(P2002면 다른 요청이 먼저 = 새 접속 아님) / 30분 지났으면 조건부 updateMany로 +1 / 아니면 lastSeenAt만). 이벤트의
  `newVisit`·메일은 화면 기준, 공용 코드는 role 표 없이 코드 기준. 메일 제목: 코드 첫 접속 "X 첫 접속 (소속사 화면)" / 화면 첫 "X 팬 화면 첫 접속" /
  그 외 "X 팬 화면 접속 (N번째)"(N = 화면 visitCount).
- **기록 초기화** `POST /admin/demo-codes/:id/reset-stats` → `resetStats(id)`: 트랜잭션으로 events·role 줄 deleteMany + 코드
  firstSeenAt/lastSeenAt null·visitCount 0, 메모리 `lastTouch`/`lastEvent`의 `${id}:` 키도 지움(로그인 유지 중이어도 다음 요청이 바로 새 접속).
  앱: 운영자 데모 입장 코드 줄 [기록 초기화](확인창, 기록 없으면 비활성).
- 자동 초기화: `DemoService.dailyReset()` `@Cron('0 4 * * *', Asia/Bangkok)` — `isEnabled()` + `DEMO_DAILY_RESET=true`, `recentlyActive(30분)`면 skip,
  아니면 `reset()`과 같은 트랜잭션 seed. 데모 계정은 고정 ID라 토큰 유지.
- 앱: `app/src/app/admin/demo-codes.tsx`(운영자 홈의 데모 섹션에서만 진입 — `ADMIN_MENU`엔 없음), 훅 `useDemoCodes` 등 `use-admin.ts`.
  만료일 입력은 한국 날짜 → 그날 23:59:59 +09:00. 링크 주소는 웹이면 `window.location.origin`, 앱이면 `https://demo.toffeechat.app`.
- 환경변수: `DEMO_ALERT_EMAIL`(받는 주소, env-check 경고), `DEMO_DAILY_RESET`, 메일은 기존 `RESEND_API_KEY`·`EMAIL_FROM_ADDRESS`.

## 소속사 통계 기간 선택·하루 기록 (2026-10-14)

- **기간**: `ActorStatsQueryDto`에 `from`·`to`(YYYY-MM-DD, `@Matches`) — `resolveRange(query)`(agency-stats.service)가 `{from, to, days}`로 바꾸고 검사
  (둘 다 있어야, 시작 ≤ 끝 ≤ 오늘(태국), 1~`MAX_RANGE_DAYS`=366일, 없는 날짜 거름 → `STATS_RANGE_INVALID` 400). 없으면 `days`(기본 30)로 오늘까지.
  `activity()`는 `[from - days, to + 1일)`을 한 번에 group by. `days > WEEKLY_AFTER_DAYS(92)`면 `bucketWeekly`로 7일씩(점의 day = 묶음 첫날).
  응답에 `from/to/days/bucket/audienceAsOf/audienceRecorded/distinctFans` 추가, 지난 날짜에 기록이 없으면 `totals.subscribers`·`subscriberCount`가 null.
  태국 날짜 도우미 `zoneDayOf`·`zoneDayStart`(stats-time).
- **하루 기록**: 모델 `ActorDailyStat(actorId, day YYYY-MM-DD, subscribers, countries Json, languages Json, @@unique([actorId, day]))`, 마이그레이션
  `20261014010000_actor_daily_stat`. `daily-stats.service.ts` — `@Cron('50 * * * *', Asia/Bangkok)` `recordToday()` → `writeDailyStats(prisma, 오늘)`이
  모든 방 upsert(구독 없는 방은 0 — "기록 없음"과 구분). `computeAudienceSnapshot(prisma, at?)`: at 없으면 `cancelledAt IS NULL`, 있으면
  `startedAt ≤ at < cancelledAt`(재구독 시 startedAt이 덮어써져 근사치라 데모 채우기에만). 구독 수는 탈퇴 계정 포함(화면 "구독 중"과 같은 기준),
  나라·언어는 탈퇴 안 한 팬만, 묶기 전 원래 수 저장 → 보여 줄 때 방별로 더한 뒤 `groupSmall`.
- `audienceFor(ids, range)`: `to`가 오늘이면 지금 상태(팬 수는 `count(DISTINCT)`), 지난 날짜면 그날 `ActorDailyStat` 합.
- **앱**: `StatsSelection = {days} | {from, to}`(`hooks/use-console.ts`, `selectionQuery`/`selectionParams`/`selectionFromParams`),
  `components/stats-range-picker.tsx`(`StatsRangeControl` + 직접 만든 달력 모달, 날짜 계산은 `utils/stat-range.ts` 단위 테스트), `RangeCaption`,
  `TrendChart`의 `formatTooltipDay`(주 단위 "9. 1.~"). 전체 순위 화면은 주소 값 `days` 또는 `from`·`to`.
- **데모**: `seedDailyStats()` — 최근 120일 각 날짜 끝 시각으로 `computeAudienceSnapshot(at)` → `createMany`.


## 내게 온 인용 답장 표시 (2026-10-13)

- `listForFan`이 메시지마다 `quotedMe`(아티스트 메시지 && `replyTo.fanUserId === 요청한 팬`) — 인용된 팬 id 자체는 안 내려줌. 앱 `QuoteBlock mine`.
- `listMine`(인박스)이 `unreadQuotedReply` — 경계(`lastReadAt`/구독 시작) 이후 아티스트 메시지 중 `replyTo.fanUserId = 나`가 있는지(`findFirst`).
- 인용 답장 알림 본문 = `pushStrings.quotedReplyPrefix` + 미리보기(아이폰 대화 알림이 title을 senderName으로 바꿔서).

## 팬 화면 인용 닉네임 제거 (2026-10-13)

- `listForFan`이 `replyTo.nickname`을 null로(팬 앱 응답에 다른 팬 닉네임이 안 실림). `listBroadcasts`·`listReplies`(아티스트·소속사)는 그대로.
- 앱 `QuoteBlock artistName` — 있으면 제목 `quote.artistReply`("{{name}}의 답장"), `mine`이면 제목 없이 배지만. 스튜디오 `quote.publicNotice`에 `{{name}}`.

## 2026-10-16 — 인박스 미리보기·둘러보기 카드 소속사

- `SubscriptionsService.listMine`: `lastMessage`를 `senderType: ARTIST`만으로(예전엔 `OR [ARTIST, fanUserId=me]`). 정렬도 이 값(없으면 `startedAt`)이라
  내 답장으로는 방 순서가 안 바뀜. 앱 `previewText`의 `inbox.you` 분기·문구 삭제.
- `actors.service` `LIST_SELECT.coupleMembers.member`에 `agency: { select: { name } }` — 앱 `agencyLabelOf(actor)`가 1인은 `actor.agency.name`,
  CP는 멤버 소속사 이름 중복 제거 후 `' · '`로. CP `Actor.agencyId`는 계속 null(소속사별 목록 필터는 그대로).
- `formatInboxTime`: 요일 분기 삭제(오늘 시각 / 어제 / `month numeric, day numeric`).

## 2026-10-19 — 자동 번역·묶음 번역

- `User.autoTranslate Boolean @default(true)`(마이그레이션 `20261016000000_user_auto_translate`), `GET /auth/me`에 포함, `PATCH /auth/me/translation-settings { autoTranslate }`.
- `POST /actors/:actorId/messages/extras/translate { messageIds (1~30), targetLanguage }` → `{ language, translations: [{ messageId, text }] }`.
  `TranslationService.translateMany`: 권한(팬 = 구독 시작 이후 스타 메시지·내 답장·보이는 인용, 안 보이는 건 조용히 제외 / 그 외 `ensureCanViewActor`),
  `MessageTranslation` 일괄 조회 → 없는 것만 ARTIST·FAN 그룹으로 `provider.translateMany` → `createMany skipDuplicates`. 엔진 예외는 경고 로그 후 그 그룹 생략.
  스로틀 60/분.
- `TranslationProvider.translateMany(items, target) → (string|null)[]`. Claude: `BATCH_TRANSLATION_SYSTEM_PROMPT`(기본 프롬프트 + 독립 번역 지시),
  `<message id="n" speaker="...">`(XML 이스케이프), `output_config.format: { type: 'json_schema', schema }` → `{ translations: [{ id, text }] }`.
  모델은 화자별(`modelFor`): artist → `TRANSLATION_MODEL`(opus-5-5), fan → `TRANSLATION_REPLY_MODEL`(기본 haiku-5-5). 서버 대체(`fallbacks: 'default'`)는
  opus/sonnet/fable만(Haiku는 미지원이라 안 보냄). 한 개짜리 `translate`도 같은 모델 선택.
- 앱: `utils/translation-batch.ts` `createTranslationBatcher(send)` — (방, 언어)별 40ms 대기 또는 30개 차면 전송, 빠진 id는 `TranslationMissingError`.
  `useMessageTranslation`의 queryFn이 이걸 씀(쿼리 키는 그대로라 기존 캐시·인용 블록 그대로). `useAutoTranslate()`(내 정보 받기 전엔 false).
  `TranslatableText`: 열림 상태 `null` = 설정 따름, 자동으로 연 게 실패하면 접힌 것처럼(`autoOpened` prop — 채팅 화면은 인용 블록과 상태를 공유해서 바깥에서 넘김).
- **2026-10-19 팬 답장 자동 번역 끔**: 환경변수 `TRANSLATION_AUTO_FAN_REPLIES`(true/1/on만 켜짐, 기본 꺼짐, `isOn` in `auth.service.ts`) →
  `GET /auth/me`의 `autoTranslateFanReplies`. 앱 `utils/auto-translate.ts` — `shouldAutoTranslate(me, 'artistMessage' | 'fanReply')`(팬 답장은
  `autoTranslate && autoTranslateFanReplies`), `showAutoTranslateSetting(me)`(ACTOR·AGENCY_STAFF는 서버 값이 켜졌을 때만 스위치 표시).
  `useAutoTranslate(kind)`, `TranslatableText`의 `fanReply` prop(스튜디오 답장 화면·콘솔 아티스트 화면). 서버는 자동/수동 요청을 구분하지 않으므로
  이 값은 앱 동작만 바꿈 — 스키마 변경 없음.

## 2026-10-20 — 아티스트 일괄 등록·연결 링크, 예약 오픈, 긴 메시지

- **일괄 등록**: `backend/src/admin/actor-import.ts`의 `planImport`(DB 없는 순수 함수 — 이름 비교 `nameKey`, CP 짝은 표 안 → 같은 소속사 기존 →
  다른 곳에 하나뿐인 이름 순으로 찾음, 같은 쌍은 한 번만) → `ActorImportService.run`(dryRun이면 계획만, 아니면 `$transaction`으로 Actor +
  `ActorAgencyHistory` + COUPLE Actor/CoupleMember, 오류 줄 있으면 `IMPORT_INVALID`). 앱은 `utils/xlsx.ts`(zip 중앙 목차 + `DecompressionStream('deflate-raw')`
  + 정규식 XML, 공유 문자열·인라인 문자열)와 `utils/sheet-import.ts`(머리글 별칭 한·영·태, CSV 구분자 자동)로 읽어 줄만 보냄. 운영자 PC 웹 전용(`lib/web-files.ts`).
  사진 묶음은 `photoNameKey`로 이름을 맞춰 기존 `/admin/uploads` → `PATCH /admin/actors/:id/images`.
- **연결 링크**: `ActorLinkToken`(sha256 `tokenHash` unique, `expiresAt`·`usedAt`·`usedByUserId`·`revokedAt`). 원문은 발급 응답에만(base64url 24바이트).
  `ActorLinksService.claim`은 트랜잭션 안에서 링크·아티스트·계정 검사 후 `updateMany(usedAt null)`로 선점 → `role=ACTOR`·`selfUserId`, 같은 계정 재시도는 성공.
  `GET /actor-links/:token`은 `@Public` + throttle. 앱 `/link/[token]`은 AuthGate에서 로그인 전에도 허용, 로그인 전이면 `lib/actor-link.ts`가 토큰을 저장소에
  두고(웹 소셜 로그인은 페이지를 다녀와서) 로그인 후 온보딩보다 먼저 돌려보냄. 연결 후 `refreshRole()`(auth-context). 링크 주소 = `EXPO_PUBLIC_WEB_URL` 또는 웹 origin.
- **예약 오픈**: `common/release/release.ts`(`isReleased`, 묶음은 `bundleOpensAt` = 묶음·든 방 중 가장 늦은 시각). 열림은 시각 비교뿐(`SubscriptionsService.ensure*Available`이
  `ACTOR_NOT_RELEASED`), 푸시는 `ReleaseService.notifyDue`(`@Cron` 매분, `releaseNotifiedAt` 조건부 updateMany 선점 → `ReleaseWatch` 팬에게 `actor-released`/`bundle-released`).
  공개 시각을 바꾸면 `releaseNotifiedAt=null`. 목록 응답(`LIST_SELECT`)에 `releaseAt`, 묶음 응답에 `opensAt`, 운영자·`/actors/mine`에 `releaseWatchCount`.
  `ReleasesModule`은 `@Global`(운영자·소속사 서비스가 수를 씀). 미발송 알림 기준 시각은 `max(마지막 메시지·생성, releaseAt)`.
  앱: `utils/release.ts`(태국 시간 입력 ↔ ISO), `hooks/use-release.ts`(`useUpcoming`은 하루 안쪽이면 공개 시각에 다시 그림).
- **긴 메시지**: `utils/long-message.ts`(`LONG_MESSAGE_CHARS=500`, `LONG_MESSAGE_LINES=15`, 코드 포인트 기준) → `components/message-text.tsx`가 자르고
  "전체보기"를 누르면 `lib/full-message.ts`(메모리)에 넣고 `/message`. `TranslatableText`가 `MessageText`를 쓰고 `full`·`sender` props, 말풍선 안 번역도 같은 길이로 자름.

## 2026-10-20 — 운영자 홈 대시보드·토피룸 모니터링

- 운영자 홈(`app/src/app/admin/index.tsx`)은 소속사 대시보드 부품(`console-charts`·`console-stats`·`console-rank`)을 그대로 씀.
  아티스트 활동 숫자는 `GET /actors/mine/dashboard`(ADMIN이면 `findMine`이 전체 방) + 새 `agencyId` 쿼리(`AgencyDashboardQueryDto`,
  SOLO는 `actor.agency.id`, COUPLE은 `coupleMembers[].member.agency.id` — `LIST_SELECT` 멤버 agency에 id 추가). 앱 `useAgencyDashboard(selection, kind, agencyId)`
  는 쿼리 문자열 전체를 queryKey로.
- 서비스 전체 추이는 `GET /admin/stats/overview?days|from&to`(`AdminStatsService.overview`, `resolveRange`·`WEEKLY_AFTER_DAYS` 재사용,
  `bucketOverviewWeekly`) — 일별 가입·신규 구독 금액 + totals/previous. `/admin/stats/daily`와 `breakdown.actors`는 삭제(쓰는 곳 없음).
  `/admin/stats` 화면은 `Redirect`로 홈.
- 토피룸 목록 `components/room-monitor-list.tsx`(`RoomMonitorList`, `admin` prop) — 소속사 `console/(tabs)/artists.tsx`와 운영자
  `admin/rooms.tsx` 공용, 행은 기존 `RoomListRow` + extra(운영 정보 줄·미발송 줄). `GET /actors/mine` 응답에 `subscriberCount`(구독 groupBy) 추가.
  검색·정렬·필터는 앱에서(방 수가 적음 — 수백 개가 되면 서버 쪽으로).
- `WideShell`: ADMIN이면 `/console/*`에서도 운영자 메뉴(모니터링 → "토피룸 모니터링", 전체 순위 → 홈 활성). 목록·입력 화면은 `pageNarrow`
  (maxWidth 960), `fullWidthPage`(홈·정산·`/console/<id>`·`/console`)만 넓게. `AdminButton`은 `useWideLayout`이면 `alignSelf: flex-start`,
  `secondary`(테두리), `AdminButtonRow`.
- 방 등록 화면 하나(`admin/actors/import.tsx`, 제목 "아티스트·CP 등록"): `EditRow`(새 아티스트, 키로 관리) + `CpEntry`(멤버 = `{kind:'row',key}` |
  `{kind:'actor',id}`) → `POST /admin/actors/import`의 `rows` + `couples: [{members:[{row}|{actorId}, …]}]`(`ImportCoupleDto`). `planImport(…, explicitCouples)`가
  엑셀 "CP 짝"(이름)과 같은 규칙으로 계획(같은 쌍 한 번, 기존 CP는 exists, 같은 사람 둘·없는 줄은 `coupleErrors` → `errorCount`). `rows`는 비어도 됨
  (`couples`가 있으면). 엑셀은 파일 안 짝은 `CpEntry`로 옮기고, 못 찾은 이름만 `partners`로 보내 서버가 기존 아티스트에서 찾음.
  패키지(묶음)는 등록과 따로 — 등록 결과의 새 CP마다 `admin/bundles/cp-set?roomId=`로. `new.tsx`·`new-couple.tsx`·앱 `useCreateActor`/`useCreateCouple` 삭제
  (서버 `POST /admin/actors`·`/admin/couples`는 남김).
- `admin/bundles/cp-set`(CP로 패키지 3개)은 묶음 상품 화면·등록 결과·패키지 없는 CP방 상세에서(`?roomId=`로 미리 선택).

## 2026-10-20 — 운영자 화면 2차(금칙어·신고·회원·종료 예정·공지 번역)

- 금칙어: `moderation/default-banned-words.ts`(`DEFAULT_BANNED_WORDS`, `WORD_BOUNDARY_LANGUAGES`, `matchesBannedWord` — 단어 경계 `(?<![\p{L}\p{M}\p{N}])…(?![…])`,
  NFC·소문자). `ModerationService.findHits`를 전송 검사·테스트가 같이 씀. `POST /admin/banned-words/defaults`(createMany skipDuplicates, `isDefault`)·`/test`.
  DTO 언어 `BANNED_WORD_LANGUAGES`(9개). 작업 기록 `BANNED_WORD_*`(targetType `BANNED_WORD`).
- 신고: `ReportsService.findForAdmin`(최근 2,000건, 메시지 × 상태로 묶음, counts·byActor) ← `GET /reports/admin`(`AdminReportsQueryDto`, 날짜는 태국 날짜 양 끝 포함).
  `findPending`·`/reports/pending` 삭제. 앱 `useAdminReports(filter)`.
- 회원: `AdminUsersService.findAll(q, role, sort, page)` → `{ items, counts, total, page, pageSize }`(`USER_PAGE_SIZE` 50, counts는 검색어만 건 groupBy), `findOne`.
  앱 `admin/users/index.tsx`(PC 표·폰 목록) + `admin/users/[id].tsx`, 조각은 `components/admin-user-panels.tsx`(RoleSection·SanctionSection·ProfileSection·AccessHistory).
- 종료 예정: `Actor.retireAt`. `roomRetireAt()`(방·CP 멤버 중 가장 이른 것) → `ensureActorAvailable`·`ensureBundleAvailable`에서 `ACTOR_RETIRING`, `BundlesService.forActor`도 제외.
  `AdminActorsService.setRetireAt`(`PATCH /admin/actors/:id/retire-at`, 미래만, 새 날짜면 `retiringFan*` 푸시)·`retireDue`(조건부 updateMany 선점, retiredAt = 예정 시각,
  `notifyRetired`) ← `RetireScheduler`(@Cron 매분). 바로 종료·재개하면 retireAt은 지움. 공개 `LIST_SELECT`·멤버 select에 retireAt.
- 공지 번역: `NoticeTranslation(noticeId, language)` + `sourceUpdatedAt` — `TranslationService.translateNotice`(제목·본문 따로 번역, 공지 updatedAt이 다르면 다시),
  `POST /notices/:id/translate`(throttle 20/분, NoticesModule이 TranslationModule import). 앱 `ExpandableItem.footer` + `NoticeTranslation`.
- 날짜 입력: `components/admin-date-field.tsx`(`AdminDateField` — monthGrid 재사용, 값은 "YYYY-MM-DD"/"YYYY-MM-DD HH:mm" 글자). `AdminChip.count`로 탭 개수.
- 마이그레이션 `20261020120000_banned_word_default_retire_at_notice_translation`.

## 운영 기능: 스토어 갱신 멈춤·알림·점검·문의·권한/2단계 인증·내보내기 (2026-10-20)

- 스토어: `subscriptions/store-renewal.service.ts`(`@Cron` 매시간, `shouldStopNow(room, expiresAt, now)`), `IapVerificationService.cancelGoogleSubscription`
  (`GOOGLE_PLAY_*` 없으면 false). 애플은 `admin-store.controller.ts`(`GET admin/store/apple-todo`, `PATCH …/sale-stopped` → `Actor/Bundle.storeSaleStoppedAt`).
- 알림: `notifications/admin-alert.service.ts`(NotificationsModule `@Global`) — `ADMIN_ALERT_EMAIL`(쉼표), `ADMIN_ALERT_KINDS`(REPORT,REFUND,IDLE,INQUIRY,CONTRACT,RETIRE).
  푸시 data `{type:'admin-alert', kind}` → 앱 `ADMIN_ALERT_SCREENS`. 2026-10-25 `ERROR` 추가(아래 Sentry, 앱은 `/admin`).
- 최근 오류(2026-10-25): `admin/sentry-issues.service.ts` — `GET admin/stats/errors`(`ErrorsView`: `NOT_CONNECTED` / `OK` / `FAILED`+직전 목록).
  `SENTRY_API_TOKEN`(개인 토큰, event:read·project:read·org:read), `SENTRY_ORG`(기본 toffeechat), `SENTRY_PROJECTS`(기본 toffee-backend,toffee-app),
  `SENTRY_API_URL`(EU면 de.sentry.io), `SENTRY_ISSUES_ENVIRONMENT`. 프로젝트별 `/api/0/projects/{org}/{p}/issues/?query=is:unresolved&statsPeriod=24h&sort=date&limit=25`,
  메모리 캐시 5분(실패 1분, 동시 요청은 한 번). `@Cron(EVERY_5_MINUTES) watch()` → `alertCandidates()`(`sentry-issues.ts`, 순수 함수 — 새 오류 = firstSeen 30분 안,
  SPIKE = stats['24h'] 마지막 두 시간 묶음 ≥ `ERROR_ALERT_HOURLY_THRESHOLD`(기본 30, 0 끔)) → `ErrorAlertSent`(@@unique issueId·kind·bucket) create 성공한 것만 notify,
  P2002면 건너뜀(여러 대·재시작 중복 방지), 3건 넘으면 한 통, 7일 지난 기록 삭제. 앱 `components/admin-errors-card.tsx`, `useAdminErrors`(5분 refetch).
- 점검·최소 버전: `app-settings/`(global, 15초 캐시) — `AppSetting(id 'app')`, `GET /app-config`(@Public), `GET/PATCH admin/app-settings`(OWNER).
  `MaintenanceGuard`는 APP_GUARD 순서상 RolesGuard 다음(req.user가 있어야 운영자 예외). 앱 `components/app-gate.tsx`, api-client `onMaintenance`.
- 공지 푸시: `PushService.sendToEveryone(compose, data)` — `reachableUser`/`deliver`로 나눔, 기기를 id 커서로 1,000개씩. `Notice.pushedAt`을 updateMany로 선점.
- 1:1 문의: `support/`(`SupportInquiry` OPEN/ANSWERED/CLOSED, `SupportMessage.fromAdmin`). 사용자 `/support/inquiries…`, 운영자 `/admin/inquiries…`.
- 계약: `Actor.contractEndAt/contractAlertedAt`, `PATCH admin/actors/:id/contract`(날짜가 바뀌면 alertedAt 초기화), `GET admin/contracts-ending`(31일, `CONTRACT_ALERT_DAYS`),
  `RetireScheduler.contracts`(`0 3 * * *` UTC = 태국 10시).
- 권한·2단계 인증: `User.adminLevel`(null = OWNER), `totpSecret/totpPendingSecret/totpEnabledAt`. `common/utils/totp.ts`(RFC 6238, ±1 스텝).
  JwtStrategy가 운영자면 `adminLevel`·`mfaEnabled`·토큰의 `mfaAt`을 req.user에. `RolesGuard`: @Roles가 붙은 라우트에서 운영자가 2단계 인증을 켰고
  `mfaAt`이 없거나 `ADMIN_MFA_HOURS`(12)가 지났으면 401 `ADMIN_MFA_REQUIRED`(`@SkipAdminMfa` 제외), SUPPORT가 `@AdminOwnerOnly()`면 403 `ADMIN_OWNER_ONLY`.
  `@AdminOwnerOnly`: admin-agencies·actor-links(admin)·bundles(admin)·demo·demo-codes·admin-store·settlements(클래스), admin-actors 쓰기, users role, app-settings,
  messages greetings/broadcast·stories 올리기·uploads·actors 닉네임/사진/배경(운영자가 아티스트로 쓸 때). `admin/admin-security.*`: `GET admin/mfa`, `POST admin/mfa/setup|enable|verify|disable`
  (enable/verify는 `mfaAt` 담긴 새 토큰), OWNER: `GET admin/admins`, `PATCH admin/admins/:id/level`(마지막 OWNER 보호 `ADMIN_LAST_OWNER`), `DELETE admin/admins/:id/mfa`.
  앱: api-client `onMfaRequired`(로그아웃 안 함) → `components/admin-mfa-gate.tsx` → `login(newToken)` + invalidateQueries. `adminMenuFor(level)`로 메뉴 숨김.
  한계: 같은 코드 30초 안 재사용 가능, 비밀키 평문 저장 — 운영자가 늘면 보완.
- 내보내기: `privacy/`(`PrivacyExportService.build`), `GET /auth/me/export`(3/분), `GET /admin/users/:id/export`(audit `USER_EXPORT`). 앱 `lib/export-my-data.ts`
  (웹 Blob 내려받기, 네이티브 expo-file-system + expo-sharing).
- 마이그레이션 `20261020180000_ops_store_stop_app_settings_inquiries_admin_mfa`.


## PC 웹 글꼴·정적 파일은 node_modules 경로로 내보내지 않기 (2026-10-20)

- `expo export -p web`은 npm 패키지 안의 asset을 `dist/assets/node_modules/<패키지>/…`로 내보내는데, Cloudflare Pages는
  `node_modules` 폴더를 업로드하지 않음 → 그 주소는 SPA fallback `index.html`(200 `text/html`)이 내려옴.
- 그래서 Noto Sans Thai는 `@expo-google-fonts/noto-sans-thai` 대신 `app/assets/fonts/NotoSansThai-{Regular,Medium,SemiBold,Bold}.ttf`
  (+ `NotoSansThai-LICENSE.txt`, OFL)를 `_layout.tsx` `useFonts`에서 `require`. 폰트 패밀리 이름(`NotoSansThai_400Regular` 등,
  `constants/theme.ts`)은 그대로.
- 새 글꼴·이미지를 패키지에서 가져올 땐 파일을 `assets/`로 복사해서 쓸 것. 확인: 빌드 후 `find dist/assets/node_modules -type f`
  (지금 남은 건 expo-router 기본 아이콘뿐 — 화면에 안 쓰임).

## 실기기 체크리스트 PC 확인에서 나온 수정 (2026-10-20)

- 팬 채팅 `useActorMessages(actorId, { enabled: subscriptionsFetched })` — `GET /actors/:id/messages`가 `lastReadAt`을 지금으로 바꾸므로
  `/me/subscriptions`를 먼저 받아 "여기까지 읽었어요" 기준을 잡음. 로딩 표시는 `isPending`(대기 중인 disabled 쿼리도 로딩).
- `utils/detect-script.ts` — 다수결 전에 hangul ×2.5, han ×3, kana ×2(영문 닉네임이 섞인 한국어가 latin으로 판정되던 것). 테스트 `utils.test.ts`.
- 사진 묶음 회수는 묶음 전체(2026-10-15 결정) — 격자 안 어느 장을 길게 눌러도 그 줄의 메뉴, 회수 대상은 `album` 전체. 소속사·운영자 모니터링
  (`console/[actorId].tsx` `MonitorBubble`)도 `groupAlbumRows` + `collapseRetracted` + `AlbumGrid`로 같은 규칙(예전엔 한 장씩 따로 보였음).
- `MessagesService.replyQuota` 응답에 `blocked`(ActorFanBlock) — 차단이면 `remaining: 0`, 앱은 `chat.replyBlocked` 안내로 입력칸을 막음.
  `REPLY_BLOCKED` 한국어 문구 "채널" → "토피룸".
- `ChatBackground` 덮개 불투명도 다크 0.72 / 라이트 0.45.
- `QuoteBlock`은 인용 글을 `showNameToken`으로 보여 줌 — 아티스트·소속사 화면에선 인용된 아티스트 메시지(CP방 서로 답장)의 `{{name}}`이 원문 그대로 오기 때문(팬 응답은 서버가 치환).
- 로컬에서 고친 웹을 데모 서버에 붙여 볼 땐 `EXPO_PUBLIC_API_URL=https://api-demo.toffeechat.app npx expo export -p web` 후 SPA로 서빙.
  localhost 출처에선 구글 로그인 버튼 iframe이 `gis is not defined`를 던짐(구글 쪽, 허용 출처가 아니라서) — e2e 마지막 화면 오류 검사에 걸리니
  e2e는 배포된 데모 주소로 돌리거나 이 오류를 무시할 것. R2 업로드도 localhost 출처는 CORS로 막힘.

## 활동 종료 환불 — 예정 알림 뒤 결제 제외 (2026-10-21)

- `Actor.retireNoticedAt`: `AdminActorsService.setRetireAt`이 `retireAt`을 처음 넣을 때 `now`, 바꿀 땐 기존 값 유지, `null`(취소) 땐 지움.
  `setRetired(false)`(재개)도 지움, `setRetired(true)`·`retireDue`는 유지(환불 판단에 필요).
- `RefundService.roomsEnded()`가 `{ at, noticedAt }` 반환 — 방마다 먼저 끝난 행(방 자체 또는 CP 멤버)의 `retiredAt`/`retireNoticedAt`, 묶음은 그중 가장 늦게
  끝난 방. `noticedAt <= chargedAt < at`이면 `ACTOR_RETIRED` 후보에서 빠지고 `STAR_IDLE` 판단으로 넘어감. 종료 뒤 결제(`chargedAt >= at`)는 알림과 무관하게 후보.
- 문구: `push-messages.ts` `retiringFanBody`·`retiredFanBody`, 앱 `actorProfile.retiringHint`, `legal-texts.ts` 3조 ③, `faq-texts.ts` 환불 답변(9개 언어).
  `LEGAL_VERSION`은 출시 전 초안이라 안 올림(10-14 방침과 같음).


## 팬 한 명 기준 보기 (2026-10-22)

- `GET /admin/users/:id/activity`(`AdminUsersService.activity`) — 팬 답장(`Message` fanUserId + senderType FAN, `_count.reports`), 그 답장에 대한 신고
  (`Report` where message.fanUserId), 그 팬이 한 신고(reportedById), `ActorFanBlock`(fanUserId, 차단한 사람·계기 답장), `AdminAction`(targetType USER, targetId).
  각각 최신 50개(`ACTIVITY_PAGE`). 앱: `FanSummaryCard`·`BillingSection`·`ActivitySection`(`admin-user-panels.tsx`), 팬(`role USER`) 상세에서만.
- 운영자 표·배지 공용 조각 `components/admin-table.tsx` — `AdminTable`(PC 넓은 화면 `useWideLayout`이면 표, 아니면 줄마다 카드), `AdminTableBlock`(제목+건수, 0이면 "없음"),
  `AdminBadge`(tone danger=`danger`, warn=`chart2`, ok=`chart1`, muted=`textSecondary`, 바탕은 그 색 12% 투명), `AdminSummaryCard`. 다른 운영자 화면을 표로 바꿀 때 재사용.
- 애플 환불 "처리 대기"(RefundRequest.checked* 칸·`/admin/refunds/waiting-count`)는 같은 날 만들었다가 사용자 결정으로 되돌림 — 마이그레이션은 main에 나가기 전이라 파일째 지움.

## 같은 CP 묶음 갈아타기 (2026-10-22)

- 그룹: `bundles/switch-group.ts` `storeGroupOf(actors)` — COUPLE 방이 정확히 하나 든 묶음만, `roomId` = 그 CP방, `level` 1(CP 멤버 전원 포함)/2. `switchTiming(from,to,platform)` —
  IOS이고 level이 커지면(내리기) `next-renewal`, 나머지 `now`. 묶음 응답(`BundlesService.toPublic`)에 `storeGroup {roomId, roomName, level}`.
- 스키마: `PurchaseCharge.kind`(`ChargeKind` PAYMENT/SWITCH_CREDIT/SWITCH_CARRY, 기본 PAYMENT) + `switchOfChargeId`, `@@unique([switchOfChargeId, kind])`
  (마이그레이션 `20261022120000_charge_kind_bundle_switch`). 환불 후보(`RefundService.candidates`)는 PAYMENT만.
- `ChargeLedgerService.creditUnused(db, purchaseId, at)` — at에 기간이 걸친 PAYMENT·CARRY(환불 안 됨, 아직 차감 안 됨)마다 `round(amount × (periodEnd−at)/(periodEnd−chargedAt))`를
  음수 SWITCH_CREDIT 줄로(원래 allocations 비율·agencyId 그대로, chargedAt = at − n ms — `@@unique([purchaseId, chargedAt])` 회피). 반환 `{totalCents, fromChargeId, periodEnd}`.
  `ChargeInput`에 `kind`·`switchOfChargeId`·`productNote`.
- `SubscriptionsService.upsertStorePurchase` — 구글 새 토큰이 처음 오면 `replacesTransactionId`(= v1 API `linkedPurchaseToken`)로 예전 구매를 찾아 이어받음(같은 사용자만).
  같은 구매인데 상품(actorId/bundleId)이 다르면 `switchStorePurchase`: creditUnused → 구매의 actorId/bundleId/priceCents·iap* 교체(구글은 iapTransactionId가 새 토큰으로) →
  IOS면 새 PAYMENT, ANDROID면 credit 합계만큼 SWITCH_CARRY(periodEnd = 새 만료) → `syncAccess(예전+새 방)`. 그 구매의 최근 PAYMENT/CARRY보다 오래된 결제면 아무것도 안 함(늦은 옛 알림).
  P2002 재시도는 한 번(`retried`). `applyStoreEvent` PAID도 replaced 토큰으로 사용자를 찾음.
- 구글 `googleTransaction` — `linkedPurchaseToken` → `replacesTransactionId`, `cancelReason === 2` → `replaced`. `googleStoreEvent` 5/13(만료·보류)에서 replaced면 IGNORED.
- API: `GET /bundles/:id/switch-from`(`switchInfo` — 같은 그룹 다른 묶음의 유효 구매·platform·timing·renewsAt, 이 묶음을 이미 가졌으면 null),
  `POST /bundles/:id/switch`(SandboxSubscribeGuard, 테스트 구독만 — 스토어 구독은 409 IAP_MANAGE_IN_STORE, 차감 + CARRY periodEnd = 예전 기간 끝).
  `POST /bundles/:id/subscribe`(테스트)는 같은 그룹 묶음이 있으면 409 `BUNDLE_SWITCH_INSTEAD`(9개 언어).
- 앱: `StoreCheckout.buy({ replaceSku })` — 안드로이드는 `getAvailablePurchases()`에서 그 상품의 토큰을 찾아 `google.purchaseToken` +
  `subscriptionProductReplacementParams {oldProductId, replacementMode: 'with-time-proration'}`(expo-iap 5.6, Play Billing 8.1+). 못 찾으면 `STORE_REPLACE_NOT_FOUND`.
  애플은 같은 그룹이라 그냥 `requestPurchase`. 화면 `subscribe/bundle/[bundleId].tsx`, 훅 `useBundleSwitchInfo`·`useSwitchBundle`.
- 테스트 `bundle-switch.spec.ts`(애플 올리기·옆으로·늦은 옛 알림·안내 시점, 구글 이어받기·이월·교체 만료 무시, 테스트 구독, creditUnused 계산·중복 방지), `switch-group.spec.ts`.
  실제 스토어 동작(특히 구글 with-time-proration 때 새 토큰의 startTime·orderId, 애플 UPGRADE 알림 순서)은 1월 샌드박스에서 확인.

## 메시지 유실·중복 방지 — 중복 방지 키, 마무리 종료, 재동기화 (2026-10-25)

- **중복 방지 키**: `Message.clientMessageId`(nullable) + `@@unique([actorId, clientMessageId])`. DTO `ClientMessageIdField()`(`messages/dto/client-message-id.ts`,
  `^[A-Za-z0-9_-]{8,64}$`, 선택 — 예전 앱 호환). `MessagesService.sentBefore(actorId, key, owner, include?, db?)` — 같은 방·같은 키 메시지가 같은 보낸 사람
  (팬: fanUserId, 스타: senderType ARTIST + senderActorId)이면 돌려주고 아니면 409 `CONFLICT`.
  - `sendReply`: 구독 확인 → `sentBefore`(차단·금칙어·한도보다 먼저) → interactive `$transaction` 안에서 `pg_advisory_xact_lock(hashtext('fan-reply:<actor>:<user>'))`
    → `sentBefore`(줄 서는 사이 저장된 것) → replyTarget/한도 → create + `lastFanReplyAt`. P2002(`isClientMessageIdConflict`)면 먼저 저장된 것. 새로 저장했을 때만 `fan-reply` 신호.
  - `sendBroadcast`: `ensureIsActorSelf` → `sentBefore(..., quoteInclude)` → (기존 검증) → create(키 포함), P2002면 먼저 저장된 것을 `presentSent`로 돌려주고 푸시·신호 없음.
  - 앱 `utils/send-retry.ts`: `newClientMessageId`, `isRetryableSendError`(네트워크 오류·5xx·408·429, `UploadCancelledError` 제외), `SEND_RETRY`(react-query
    `retry` 2번·`retryDelay` 1s·2s…), `PendingSends<Extra>` — 모듈 단위 Map(signature → {key, extra}), `settle(sig, error?)`는 성공·재시도 불가 실패면 지움.
    signature: 답장 `${actorId}|${body}`, 스튜디오 `${actorId}|${attachment.uri}|${body}|${replyToMessageId}`(extra = 올린 `mediaKey`·`thumbnailKey`·`thumbhash`).
    두 훅 모두 `onSettled`에서 새로고침. UI `components/send-retry-bar.tsx`(팬 채팅: 입력칸 글이 실패한 글과 같을 때만, 스튜디오: `sendFailed` 상태).
- **마무리 종료**: `common/lifecycle/shutdown.service.ts` `ShutdownService`(@Global `LifecycleModule`) — `requestStarted()`(끝 함수 반환, 중복 호출 안전),
  `track(promise)`, `pending()`(요청 수·작업 수·`isCallbackRunning`인 cron 이름), `beginDrain()`(draining + 모든 CronJob.stop), `drain(timeoutMs)`.
  `main.ts`: 미들웨어로 요청 수 셈(`/realtime` 제외, draining이면 `Connection: close`), SIGTERM/SIGINT → `beginDrain` → `RealtimeService.closeStreams()` →
  `drain(SHUTDOWN_GRACE_MS || 25000)` → `app.close()` → `exit(0)`, 두 번째 신호면 exit(1), grace+5초 강제 타이머(unref). `/health/ready`는 draining이면 503.
  `PushService.sendToUsers/sendToEveryone/notifyActorStaff`는 `shutdown.track(...)`. cron은 `common/lifecycle/cron.ts`의 `Cron`(= `@nestjs/schedule` Cron +
  `waitForCompletion: true` — cron 4.x는 이 옵션이 있어야 `isCallbackRunning`이 실행 중을 나타내고 겹치는 실행을 건너뜀). `lifecycle.spec.ts`가 직접 import를 막음.
  Nest 12 `close()` 순서는 callDestroyHook → callBeforeShutdownHook → dispose(http close) → callShutdownHook(그래서 기본 방식으론 DB가 먼저 끊김).
- **실시간 재동기화**: `RealtimeEvent.kind`에 `resync`(서버 안 신호, pg_notify 안 거침) — `RealtimeService.listen()`이 두 번째 이후 LISTEN 성공 때 발행,
  컨트롤러가 수신 대상과 무관하게 모든 연결로. `streamsClosed$`·`acceptingStreams`·`closeStreams()`(배포 시작 때 SSE만 먼저 닫음, LISTEN은 app.close까지 유지).
  앱 `lib/realtime.ts`: `refreshLiveQueries`(messages·chat-media·reply-quota·my-subscriptions·my-bundles·actor-broadcasts·actor-replies·my-actors 무효화) —
  `resync` 신호, 그리고 ready까지 갔던 연결이 서버 쪽 사유(끝남·오류·멈춤)로 끊긴 뒤 다시 ready가 오면. 멈춘 연결 감시 `STALL_MS` 70초(10초마다 확인).

## 운영자 홈 오늘 숫자 → 목록 (2026-10-25)

- 숫자와 목록이 같은 조건이 되게 summary와 같은 where를 씀. 날짜는 `resolveRange`(days 또는 from~to, 태국 날짜) → `rangeBounds`(`agency-stats.service.ts`, [첫날 0시, 끝날 다음 날 0시)).
- `GET /admin/users?dateField=joined|active&days|from&to` — `AdminUsersService.findAll(..., period)`: `createdAt`/`lastActiveAt`를 그 범위로 + `deletedAt: null`
  (summary의 `FAN_WHERE`와 맞추려고. 역할별 counts도 같은 조건). 카드는 `role=USER`를 같이 넘김.
- `GET /admin/stats/subscription-events?days|from&to&type=STARTED|CANCELLED` — `SubscriptionEvent` 최신순 최대 `EVENT_LIST_LIMIT`(500) + 종류별 counts. 팬 필터 없음(summary와 같음).
- `GET /admin/stats/message-rooms?days|from&to` — `message.groupBy([actorId, senderType])`, 지운 메시지 포함(summary와 같음). 앱은 `RoomMonitorList messagePeriod`로
  `/actors/mine` 목록을 이 결과에 있는 방만 거르고 아티스트 메시지 많은 순.
- 앱: 홈 카드는 `router.push`로 `/admin/users`·`/admin/subscriptions`(새 화면)·`/admin/rooms`에 `from/to`(오늘 = `thaiToday()`) 또는 `days`를 넘기고, 각 화면은
  `useLocalSearchParams` → `selectionFromParams`로 첫 상태를 정함. 기간 안내 문구는 `selectionLabel`(`stats-range-picker.tsx`). 카드 아래 작은 줄은 안쪽 `Pressable`(웹에서 바깥 카드 onPress가 같이 안 불리는 것 확인).

## 아티스트 상태메시지 (2026-10-25)

- `Actor.statusMessage String?`(마이그레이션 `20261025090000_actor_status_message`). COUPLE 행은 안 씀 — 카드는 `coupleMembers.member.statusMessage`.
  `ActorsService` LIST_SELECT·멤버 select, `ADMIN_ACTOR_SELECT`에 포함(공개 `GET /actors/:id`에도 나감 — 닉네임·대화방 사진과 같은 수준).
- 검사 공용화: `common/status-message/status-message.ts` `cleanStatusMessage(raw, moderation)`(NFC·공백 정리, 60자 = `STATUS_MESSAGE_MAX_LENGTH`, `\p{Cc}\p{Cf}`, 금칙어 →
  `STATUS_MESSAGE_*` 오류, 빈 값 null). `AuthService.updateProfile`(팬)도 이걸 씀.
- `PATCH /actors/:id/status-message`(`@Roles(ACTOR)`) → `ActorsService.updateStatusMessage` — `ensureIsActorSelf` 반환값(SOLO면 그 id, COUPLE이면 내 멤버 id,
  운영자의 COUPLE이면 null → 403)에 저장, 응답은 요청한 방 `findOne`. 운영자: `PATCH /admin/actors/:id/clear-status-message`(OWNER 아니어도 됨 — 팬 `clear-profile`과 같음),
  `AdminAction` `ACTOR_STATUS_CLEAR` detail `{statusMessage}`.
- 앱: `studio/[actorId]/profile.tsx` `StatusMessageForm`(역할 ACTOR일 때만, CP방은 `useMyActors()`의 SOLO id와 겹치는 멤버), `chat-profile/[actorId].tsx` 카드·멤버 줄,
  `admin/actors/[id].tsx` `StatusMessageSection`(SOLO만, CP는 멤버 줄에 표시), `admin/actions.tsx` detail에 `statusMessage`.

## 1:1 문의 종류 필터·사진 첨부 (2026-10-25)

- 스키마: `SupportAttachment { messageId → SupportMessage (Cascade), objectKey, sortOrder }` — 마이그레이션 `20261025100000_support_attachments`(손으로 작성, 로컬 Postgres에
  `migrate deploy` + `migrate diff --exit-code` 통과). 메시지당 `INQUIRY_PHOTO_MAX = 3`(서버 `support.service.ts`, 앱 `use-support.ts` 같은 값).
- 업로드: `POST /support/uploads {contentType, sizeBytes}`(로그인한 누구나, 20/분) → `MediaService.createUploadAt(supportUploadPrefix(userId), 'PHOTO', …)` =
  `users/<쓴 사람 id>/support/`. 운영자 답변 사진도 **운영자 자신의 경로**. 글 보낼 때 `photoKeys[]` → `verifyAt`(경로·HEAD·매직 넘버, 안 맞으면 저장소에서 지우고 400).
  중복 키는 하나로, 4장 이상 `INQUIRY_PHOTO_LIMIT`, 글·사진 둘 다 없으면 `INQUIRY_EMPTY`(새 문의는 DTO에서 body 필수). 응답은 `attachments: [{id, url}]`(`resolveImageUrl`,
  저장소 미설정이면 url null). 키는 응답에 안 나감.
- 삭제: `DELETE /support/inquiries/:id`(본인), `DELETE /admin/inquiries/:id`(운영자, audit `INQUIRY_DELETE` + detail `{title, userId}` — 지운 뒤엔 제목을 못 찾아서).
  행은 cascade, 파일은 `deleteQuietly`. 탈퇴(`AuthService.deleteAccount`)는 트랜잭션에서 `supportAttachment.deleteMany({message:{inquiry:{userId}}})` 후 파일 삭제, 문의 글은 남김.
  고아 정리(`UploadCleanupService.referencedKeys`)가 `SupportAttachment.objectKey`를 참조로 셈 — 올리고 안 보낸 사진만 하루 뒤 지워짐(`users/` prefix라 원래 훑던 경로).
- 운영자 목록: `GET /admin/inquiries?status=&category=` → `{counts, categoryCounts, items}`. `groupBy(['status','category'])` 한 번으로 서로 거른 개수(상태 개수는 고른 종류
  안에서, 종류 개수는 고른 상태 안에서). 목록에 없는 옛 category 값은 "기타"로 셈.
- 알림·푸시: 운영자 알림 본문 끝에 "(사진 N장)", 사진만 보낸 운영자 답변의 회원 푸시 본문은 `pushStrings().media.PHOTO`. audit `INQUIRY_REPLY` detail `{photos}`.
- 내 정보 받기: 문의 글마다 `photos`(장수)만.
- 앱: `components/inquiry-photos.tsx` — `InquiryPhotoPicker`(expo-image-picker `allowsMultipleSelection`+`selectionLimit`, 웹은 limit를 안 지켜 slice, 올리기는 보낼 때)·
  `InquiryPhotoStrip`(누르면 `/media-viewer` 한 장 모드 — 확대·저장). 문구는 props(회원 9개 언어 `inquiry.*`, 운영자 한국어). 업로드 `lib/upload-media.ts uploadInquiryPhoto`,
  훅 `uploadInquiryPhotos`(차례로 올림)·`useDeleteInquiry`·`useDeleteAdminInquiry`, `useAdminInquiries(status, category)`.
- 검증: 단위 `support.service.spec.ts`(8개), `upload-cleanup.service.spec.ts` 갱신. moto_server로 실제 업로드 E2E(올리기→조회 URL 바이트 일치, 남의 경로 키·4장·빈 글·
  가짜 PNG 400, 운영자 사진만 답변, 필터 개수, 본인 삭제·남이 지우기 404, 탈퇴 후 사진 0장·글 남음, 저장소 파일 전부 삭제) + 웹(회원 폰 폭·운영자 PC/폰 폭, 전체 화면 보기).
## 배포 체계 — 워크플로·자동 점검 (2026-10-25)

절차·비밀값·되돌리기는 `deploy-runbook.md`. 여기는 구현 결정만.

- **프리뷰는 기존 자동 배포를 그대로 씀**: Railway `toffee-demo`·Pages `toffee-demo`가 main을 배포하므로 `deploy-preview.yml`은 배포를 "거는" 대신
  `/health`·`/version.json`의 `commit`이 목표 커밋(또는 그걸 포함하는 새 커밋, `git merge-base --is-ancestor`)이 될 때까지 기다림 — Railway·Cloudflare 토큰 없이 돎.
  프로덕션은 자동 배포를 끄고 `serviceInstanceDeployV2(commitSha)`(Railway GraphQL, project token은 `Project-Access-Token` 헤더)·`wrangler pages deploy`로 커밋을 지정.
- 서버 커밋: `GET /health` → `commit: RAILWAY_GIT_COMMIT_SHA || GIT_COMMIT_SHA || null`. 웹: `app/scripts/write-version.mjs`가 `dist/version.json`
  (`WEB_COMMIT_SHA || CF_PAGES_COMMIT_SHA || GITHUB_SHA || git`). SPA라 파일이 없으면 index.html이 200으로 와서 JSON 파싱 실패 = "모름"으로 처리.
- **plan.mjs**: 기준 = 떠 있는 커밋 → `deployed/<env>` 태그 → 없음(전부). OTA 기준은 EAS `update:list`의 `gitCommitHash`만(태그로 짐작하면 OTA를 못 한 채
  태그만 옮겨진 경우 변경을 놓침). 네이티브 판단 = 경로 목록 + `app.config.ts`는 주석만 바뀐 diff 제외 + `package-lock.json` 버전이 바뀐 패키지 중
  `node_modules/<pkg>`에 `ios`/`android`/`expo-module.config.json`/`react-native.config.js`가 있는 것(설치 전이면 이름 패턴). 네이티브면 `rev-list --first-parent`로
  처음 네이티브가 바뀐 커밋을 찾아 그 부모(`ota_before_native`)까지 OTA. 마이그레이션 위험 문장은 정규식(주석 제거 후).
- **"프리뷰 확인" 기록** = 커밋 상태 `deploy/preview`(GITHUB_TOKEN `statuses: write`) — 운영 워크플로 plan 작업이 `gh api commits/<sha>/statuses`로 검사.
  되돌리기는 `deploy/production` 상태가 있는 커밋만. 태그 `deployed/*`는 `git push -f`(GITHUB_TOKEN이라 다른 워크플로를 깨우지 않음).
- **승인**: `deploy` 작업에만 `environment: production`(Required reviewers) — 운영 비밀값이 그 환경에만 있어서 plan 작업은 운영에 접근 못 함.
  plan 요약(GITHUB_STEP_SUMMARY)이 승인 화면 위에 보임.
- **SmokeModule**(`backend/src/smoke`): `POST /smoke/session`(Public, 분당 5회, `x-smoke-secret` sha256 다이제스트끼리 `timingSafeEqual`) → 트랜잭션으로 고정 ID
  점검 아티스트(ACTOR)·팬(USER)·대화방(`retiredAt = epoch` → 둘러보기·검색·구독 차단, `agencyId` null → 소속사·정산 제외, 구매 없이 `Subscription` 직접 → 매출 0,
  `notificationsMuted`·`autoTranslate=false`) upsert + 하루 지난 점검 메시지 삭제 → `AuthService.issueShortAccessToken`(10분, `dac` 없음 — 데모 접속 기록 안 남김).
  dev-login 대신 이걸 쓰는 이유: 운영엔 dev-login이 없고, 데모에서도 공용 코드 로그인은 소속사 접속 기록·"최근 30분 사용 중이면 새벽 초기화 건너뜀"에 걸림.
  메시지는 `silent: true` 방송 → 팬 목록 → 팬 답장(새 방송마다 답장 한도가 새로 계산) → 둘 다 회수. 운영에선 `SMOKE_TEST_SECRET` 32자 미만이면 env-check 오류.
- 앱 Sentry `environment`: `__DEV__` → development, 그 외 `Updates.channel`(preview·production), 웹은 채널이 없어 `EXPO_PUBLIC_ENABLE_DEV_LOGIN === 'true'`면 preview —
  예전엔 프리뷰 빌드도 production으로 섞였음. 서버는 `SENTRY_ENVIRONMENT`(데모 `demo`).
- 운영 DB 백업(`.github/actions/db-backup`): PGDG `postgresql-client-17` → `pg_dump -Fc --no-owner` | `gpg --encrypt`(공개키만 runner에) | `aws s3 cp -`(R2,
  region `auto`) → 크기 확인. 데이터 수정 워크플로는 `BEGIN; <file>; ROLLBACK;`으로 command tag(`UPDATE n`·`DELETE n`·`INSERT 0 n`) 합을 세고, 적용 직전에 한 번 더 센 뒤 COMMIT.

## 코드 전수 점검 1차 (2026-10-27)

자세한 목록·남은 일은 작업 로그 2026-10-27. 구조가 바뀐 것만:

- **스토어 결제 = 앱 전체에 하나**(`app/src/hooks/use-store-purchase.ts`): `useIAP` 대신 모듈이 `initConnection`·`purchaseUpdatedListener`를 한 번만 걸고,
  `useStorePurchaseSync()`(`_layout` SessionEffects, 팬 계정·네이티브만)가 로그인·앱 복귀(10분 간격) 때 `getAvailablePurchases` → `/me/purchases/restore` →
  서버가 받은 거래만 `finishTransaction`. 결제 화면은 상품 ID별 waiter로 결과만 기다림(`STORE_PURCHASE_PENDING` = 안드로이드 결제 대기).
  결제 화면이 기다리는 거래는 팬이 아닌 계정도 처리.
- **서버 구글 acknowledge**: 확인·알림 처리 뒤 `acknowledgementState` 0이면 `purchases.subscriptions…:acknowledge`(실패는 경고만). `paymentState` 0은 `IAP_PAYMENT_PENDING`.
- **애플 검증기 2개**: 운영 검증기 먼저, `INVALID_ENVIRONMENT`(알림은 `INVALID_APP_IDENTIFIER`도)면 샌드박스. `APPLE_IAP_ENVIRONMENT=SANDBOX`는 샌드박스만.
  운영 검증엔 `APPLE_APP_ID` 필수(없으면 503). 샌드박스 거래는 `ChargeSource.SANDBOX`.
- **환불된 거래로 재오픈 금지**: `reopensRefunded()` — 닫힌(또는 없는) 구매에 그 `storeTransactionId` 결제가 `refundedAt`이면 확인은 `IAP_EXPIRED`, 알림은 무시.
- **회복 구독**: 애플 `DID_RENEW/BILLING_RECOVERY`·구글 RECOVERED(1)는 `recovered` → `syncAccess(…, resumeSince)`가 그 구매가 닫힌 뒤 닫힌 방만 `startedAt` 유지하고 엶.
  `syncAccess`·`closePurchase`는 조건부 `updateMany`라 여러 서버가 동시에 돌아도 STARTED/CANCELLED 이력 한 번.
- **정산 이월**: `compute()`가 전 달 마감 스냅샷에서 마이너스 지급(소속사 합계 / 무소속 아티스트 개별)을 `adjustmentCents`로 가져옴, 출력에 `carriedCents`.
- **운영자 2단계 인증**: `RolesGuard`가 `@Roles` 유무와 관계없이 ADMIN 요청마다 확인. 코드 화면 전에 필요한 API만 `@SkipAdminMfa`(`/auth/me`, 푸시 기기 해제, 2단계 인증 API).
  `PUT /auth/me/push-devices`는 일부러 예외 아님(코드 확인 전 토큰으로 운영자 알림 등록 금지 — 앱이 복귀 때 다시 등록).
- **운영자 대상 조치**: `assertCanManageUser()`(admin-users.service) — 대상이 ADMIN이면 OWNER만, 자기 자신 제재 금지, 마지막 OWNER 정지·차단 금지.
- **데모 초기화 이중 잠금**: `demoWipeBlocker()`(demo-mode.ts) — `NODE_ENV`에 더해 데모 시드 운영자 ID 존재 + 7일 넘은 APPLE/GOOGLE 결제 없음.
- **번역**: 인용으로만 보이는 메시지는 120자만 번역하고 공용 캐시에 안 씀. `inFlight` 맵으로 메시지×언어 동시 호출 하나로(서버 간 잠금은 안 함 — 유료 호출 동안 DB 연결을 잡고 있게 돼서).
- **파일 삭제 전 참조 확인**: 메시지 회수·문의 삭제·스토리 정리 때 같은 키를 쓰는 다른 줄이 있으면 파일을 지우지 않음.
- **앱 세션 초기화**: `app/src/lib/session-reset.ts`의 `onSessionReset`에 모듈 상태(소속사 알림 숫자, 보내는 중 답장)를 등록 → 로그아웃·401 때 `resetSessionState()`.

## 로그인 세션·토큰 세대, 배분율 달별 이력 (2026-10-27)

- **토큰**: `{sub, role, sid, tv, dac?, mfaAt?}`. `issueAccessToken(user, {demoCode, mfaAt, sessionId, client})` — sessionId가 없으면 `AuthSession`을 만듦
  (만료 = `JWT_EXPIRES_IN`, `jwtLifetimeMs`), 있으면 이어 씀(2단계 인증 확인·켜기는 같은 기기라 이어 씀). 배포 점검용 짧은 토큰은 세션 없이 tv만.
- **확인**: `JwtStrategy`가 사용자 조회에 `authSessions where id = sid`를 같이 붙여 한 번에 읽고, 제재·탈퇴 확인 뒤 `tokenSessionValid()`(auth-sessions.ts) —
  tv ≠ `User.tokenVersion`, 또는 sid가 있는데 세션이 없음·끊김·만료면 401 `SESSION_EXPIRED`. sid 없는 옛 토큰은 tv만 확인. 실시간 연결의 주기 확인도 같은 함수.
- **끊기**: `revokeAllSessionsData()`를 `user.update` data에 끼워 tv +1 + 세션 일괄 revokedAt(한 번의 갱신) — 정지·영구차단(admin-users), 2단계 인증 초기화·끄기
  (끄기는 지금 세션만 남기고 새 tv 토큰), `POST /auth/logout-all`, 운영자 `POST admin/users/:id/sign-out`. `POST /auth/logout`은 그 세션만.
- **연장**: `POST /auth/refresh`(SkipAdminMfa, 분당 10회) — 세션 expiresAt·refreshedAt 늘리고 같은 sid·dac·mfaAt로 다시 서명(조건부 updateMany라 그 사이 끊겼으면 401).
  sid 없는 옛 토큰이면 새 세션. 앱(auth-context)은 역할을 받은 뒤 한 번 + 앱 복귀 때 12시간 간격.
- **정리**: `AuthSessionCleanupService` 매일 04:40(방콕) — expiresAt·revokedAt이 30일 지난 줄 삭제.
- **배분율**: `AgencyShareRate(agencyId, fromMonth, percent)` — `shareRateBook`/`shareRateAt`(settlements/share-rates.ts): fromMonth ≤ 그 달인 마지막 줄, 줄이
  하나도 없으면 `revenueSharePercent` → 기본값. `compute()`는 배우별로 비율별 금액(`byPercent`)을 모아 `splitRevenue`를 비율마다 더함(한 비율이면 예전과 같음).
  이번 달 결제 = rate(M), 마감된 달 조정 = rate(그 결제의 달), 이월 = 앞 달 표의 `basesByPercent`(없으면 그 표의 sharePercent). 섞였으면 소속사 줄에 `sharePercentsUsed`.
  운영자 API `admin/agencies/:id/share-rates`(GET·POST·DELETE `/:fromMonth`·POST `/founding`) — 마지막 마감 달 이하면 `SHARE_RATE_MONTH_CLOSED`, 바꿀 때마다
  `revenueSharePercent`를 이번 달 값으로 맞춤(옛 PATCH는 이번 달 줄로 저장).

## 결제 실패 표시·다음 결제일·공지 새 글·운영정책 (2026-10-28, 버블 비교)

- **결제 실패(유예 중)**: `Purchase.billingIssueAt`(마이그레이션 `20261028100000_purchase_billing_issue`). `applyStoreEvent`의 `GRACE`(애플
  DID_FAIL_TO_RENEW+GRACE_PERIOD, 구글 type 6)가 처음일 때 기록, `writeStorePurchase`·`switchStorePurchase`(결제됨)가 null로. 애플 유예 없는 실패는 그대로
  IGNORED(만료 정리가 닫음 — 스토어에서 유예 기간을 켜야 함, `store-submission.md` 6번). `listMine` 응답에 `billingIssue`(방을 여는 구매 중 하나라도).
- **다음 결제일**: `renewsAtOf(covering)` — 자동 갱신 예정(willRenew) 스토어 구매의 가장 이른 `iapExpiresAt`. 테스트 구독이면 null(앱은 "스토어에서 확인").
- **공지 새 글**: 서버 변경 없음 — 앱 `useHasNewNotice()`/`useMarkNoticesSeen()`(use-support.ts)이 마지막으로 본 공지 시각을 `preference-storage`
  (`noticesSeenAt`)에 저장. 처음이면 최근 14일 공지만 새 글. 기기별(여러 기기면 기기마다 따로 사라짐).
- **운영정책**: `LegalDoc`에 `policy` 추가(`legal-texts.ts` POLICY, 한국어 초안) → `/legal/policy`·`/legal/policy/sections`, 앱 `/policy`. 동의 버전
  (`CURRENT_TERMS_VERSION`)은 안 올림 — 새 동의를 받지 않는 안내 문서.
- **캡처 경고**: `useScreenshotWarning(enabled, 'profile')` — 아티스트 프로필·토피룸 프로필 카드.
- **FAQ**: `faq-texts.ts` 9개 분류 43개(테스트가 언어별 개수 일치 확인).

## 프로필 카드 배경·업로드 정리 대상 (2026-10-28)

- `Actor.profileBackgroundUrl` — `ActorsService.setBackground(userId, actorId, field, key)`가 `chatBackgroundUrl`·`profileBackgroundUrl` 공용(권한 `ensureCanViewActor`, 키는 `checkImageKey` = 배우 프로필 업로드 자리). 바뀐 옛 파일은 네 이미지 칸(공식·대화방·두 배경) 어디에도 안 남을 때만 지움. 앱 `ChatPhotoEditor target="profileBackground"`.
- `UploadCleanupService.referencedKeys`에 두 배경 칸 추가 — 전엔 `chatBackgroundUrl`이 빠져 배경 파일이 하루 뒤 고아로 지워졌음. **배우 이미지 칸을 새로 만들면 여기도 꼭 넣을 것.**

## 코드 전수 점검 2차 (2026-10-28)

자세한 목록은 작업 로그 2026-10-28. 구조·규칙이 바뀐 것만:

- **환불은 갈아타기 줄까지**: `ChargeLedgerService.markRefunded/unmarkRefunded`가 `switchOfChargeId`로 그 결제를 가리키는 SWITCH_CREDIT·SWITCH_CARRY도 같이 표시.
  `compute()`의 `refundedCents`는 실제 결제만, SWITCH_CREDIT 배분율은 원래 결제(`switchOfChargeId`)의 달(`rateMonthOf`).
- **마감 시각**: `close()`가 `closedAt: now`(호출 시각)를 직접 저장 — DB 기본값(저장 시점)과 계산 시작 사이 공백 제거.
- **결제 금액**: `recordFor()`는 `amountCents` 지정 > 같은 통화의 `storeAmountMilli / 10` > 정가 순.
- **스토어 알림 경로**: `upsertStorePurchase(…, { fromStore: true })`는 판매 가능 확인을 건너뜀. 알림으로 처음 만드는 구매는 `subscribeBlockReason()`(PENDING·UNDERAGE)이면
  방을 안 열고 `AdminAlertService.notify('REFUND', …)`. 기록에 없는 `storeTransactionId` 환불은 열린 구매를 닫지 않고 알림. 만료일은 `updateMany(where iapExpiresAt < new)`로만 늘림.
  구매 복원은 `ensureCanSubscribe(…, { allowOldTerms: true })`. 구글 갱신 `purchasedAt` = min(지금, 만료 − 1개월).
- **토큰**: `issueShortAccessToken`은 `short: true` → `AuthenticatedUser.shortLived` → `/auth/refresh` 거절. `revokeAllSessionsData()`(keepSessionId 없을 때)는
  `pushDevices.deleteMany`도.
- **2단계 인증**: `matchTotpStep()`이 맞은 30초 칸 번호를 돌려줌. `AdminSecurityService.checkCode()` — `totpLockedUntil`이면 `ADMIN_MFA_LOCKED`(403), 맞으면
  `updateMany(where totpLastStep < step)`(재사용·동시 사용 1번만), 틀리면 `totpFailedCount` +1, 10번이면 15분 잠금 + 작업 기록. `adminMfaTtlMs()`는 요청 때 읽음.
- **오류 처리**: 소셜 검증 라이브러리 오류 → 401, fetch 실패 → 503 `SERVICE_UNAVAILABLE`. `asNotFound()`가 Prisma P2025를 404로. `scrubText()`(JWT·이메일)를 Sentry 이벤트의
  exception value·message와 처리 안 된 예외 로그에 적용, 바디 가리기에 `code`·`state`·`secret`.
- **나이**: `localNowFor(countryCode)`(나라 시차, 모르면 +14)로 `calculateAge`. 생년월일 저장은 `updateMany(where birthDate null)`. `TRUST_PROXY`는 숫자만(`true` → 1).
- **푸시 전체 발송·메시지 나눠 받기**: Prisma `cursor + skip: 1` 대신 키셋(`id > 마지막`, 메시지는 `(createdAt, id)` 기준 `olderThan()`). 기준 줄이 지워져도 빠지거나 멈추지 않음.
  목록 기본 한도: `listForFan`(limit 없음) 500, `listReplies` 200, `listBroadcasts` 200(`limit`/`before` 선택).
- **실시간**: 첫 `loadAudience` 실패면 스트림을 닫음(앱이 다시 연결), 주기 새로고침 실패는 지난 목록 유지. 데모 코드는 `DemoAccessService.assertActive`로 다시 확인.
- **앱**: `reportUnauthorized(code, message, usedToken)` — 지금 토큰과 다르면 무시. `PendingSends` 항목 10분 TTL. 구매 복원 20개씩. 결제 화면 `storeExpected`(네이티브 + 상품 ID)면
  스토어 결제만(연결 전엔 로딩).

## 코드 전수 점검 3차 (2026-10-28)

자세한 목록은 작업 로그 2026-10-28(3차). 구조·규칙이 바뀐 것만:

- **구글 실제 청구 금액**: `googleCharged(body)` — `paymentState 2`(무료 체험)면 0, `introductoryPriceInfo`가 있고 결제 순번(첫 결제 0, `..N`이면 N+1)이
  `introductoryPriceCycles`보다 작으면 도입 가격, 아니면 `priceAmountMicros`. v1 응답의 `priceAmountMicros`는 늘 정가.
- **스토어 PAID 알림**: `expiresAt <= now`면 `ledger.record`(기존 구매가 있고 storeTransactionId가 있을 때)만 하고 방은 열지 않음.
- **방 열고 닫기 직렬화**: `syncAccess()` 첫 줄에서 `pg_advisory_xact_lock(hashtext('subscription-access:<userId>'))` — 만료 닫기와 새 구매가 동시에 와도
  한쪽이 다른 쪽 커밋을 본 뒤 판단. 모든 호출이 `$transaction` 안(테스트 목에 `$executeRaw` 필요).
- **종료 대기**: `ChargeLedgerService.onApplicationBootstrap`의 `fillMissing()`, 공지 푸시(번역 포함)를 `ShutdownService.track()`에. e2e는 `drain()` 후 `app.close()`.
- **권한**: `deleteBroadcast` 소속사 직원 — 보낸 배우(`senderActorId ?? actorId`)의 `agencyId`가 직원 소속사와 같아야(CP방 자체·운영자 발송은 거절).
  `AdminUsersService.assertCanView()` — 상세·결제·활동·접속 기록 모두(본인 제외 `assertCanManageUser`). `BlocksService.block` — ADMIN·그 방을
  `ensureCanViewActor`로 볼 수 있는 계정은 `BLOCK_FANS_ONLY`, 그 밖 역할은 차단 가능.
- **기타 서버**: 생일 축하 저장 실패는 P2002만 조용히 넘김. `SENSITIVE_HEADERS`에 `x-smoke-secret`. `findMine(userId, { preview: false })` — 대시보드·기록은 방별
  마지막 메시지 쿼리를 건너뜀.
- **배포 스크립트·워크플로**: `plan.mjs`의 "기본값 없는 NOT NULL 컬럼" 검사는 쉼표까지(`(?![^;,]*DEFAULT)`). `db-data-fix-production.yml`의 `reason`,
  `deploy-production.yml`의 `ota_base`는 `env:`로 받아 쓰고 `ota_base`는 `^[0-9a-f]{7,40}$` 확인.
- **앱**: 채팅방 오류 화면은 `isError && !data`일 때만(403은 그대로). `loadToken()`의 SecureStore 읽기 실패 → null. `login()` 실패 시 이미 로그인한 상태였으면
  앞 토큰으로 되돌림, `logoutAll()` 끝에 `signedOutReason` 비움. 화면 캡처 경고 표시 여부는 모듈 변수 하나. `restorePurchases()`는 `handling`·`waiters`에 있는
  거래를 빼고 보내는 동안 `handling`에 넣음.

## 장기 구독 혜택 — 답장 글자 수·"1년+" 배지 (2026-10-29)

- 스키마(`20261029120000_subscription_streak`): `Subscription.streakStartedAt DateTime @default(now())` — 끊기지 않고 이어서 구독한 기간의 시작.
  기존 행은 `startedAt`으로 채움. `startedAt`(팬에게 대화를 보여 주는 시작점·재구독 시 이전 대화 비공개)과 따로 둔 이유: 24시간 유예로 이어서 세도
  대화 범위는 바꾸지 않으려고.
- `SubscriptionsService.syncAccess`: 닫힌 방을 다시 열 때 `cancelledAt`이 `SUBSCRIPTION_STREAK_GRACE_HOURS`(기본 24) 안이면 `streakStartedAt` 유지,
  아니면 now. `resumeSince`(결제 실패 회복) 경로는 원래대로 아무것도 안 바꿈. 개인 → 묶음 전환은 방이 안 닫혀서 그대로.
  IAP는 만료 후 `sweepExpired`가 `IAP_EXPIRY_GRACE_HOURS`(24) 뒤에 닫으므로, 스토어 만료 기준으로는 최대 약 48시간까지 이어짐(넉넉한 쪽).
- 규칙은 `backend/src/subscriptions/streak.ts` 한 곳: `REPLY_LENGTH_TIERS`(지난 날수 0/90/180/365/730 → 100/150/200/300/500), `YEAR_BADGE_DAYS = 365`,
  `countReplyChars`(코드 포인트 중 `\p{M}`·U+200B~200D·2060·FE00~FE0F·1F3FB~1F3FF·E0020~E007F 제외). 앱 `app/src/utils/reply-length.ts`가 같은 규칙
  (Hermes가 `\p{M}`을 모르면 코드 포인트로 — 앱이 더 많이 세서 서버 거절은 없음).
- `sendReply`: 차단 확인 뒤 `countReplyChars(body) > replyMaxLength` → 400 `REPLY_TOO_LONG {limit}`(9개 언어). DTO `@MaxLength`는 1000 → 2000(결합 기호·
  이모지까지 센 상한, 실제 한도는 서비스).
- `GET /actors/:id/messages/reply-quota`에 `maxLength`·`streakStartedAt`·`nextMaxLength`·`nextMaxLengthAt` 추가(옛 앱은 무시). `GET /subscriptions/me`
  행에 `streakStartedAt`(스프레드)·`yearBadge`·`replyMaxLength`. `listReplies`의 `fanUser.yearBadge` — 팬의 그 방 활성 구독(`subscriptions where actorId,
  cancelledAt null take 1`)으로 계산.
- 앱: 채팅 입력창 위 `글자 수/한도`(넘으면 빨강 + 보내기 막음 + 다음 단계 날짜), 구독 관리 상세 "구독 시작 · N일째"를 `streakStartedAt ?? startedAt`로,
  답장 글자 수·배지 줄, 목록 카드 이름 옆 `YearBadge`(`components/year-badge.tsx` — tintSoft 바탕 + chart1 글자). 스튜디오 답장 화면·소속사 콘솔 답장 탭 이름 옆.
- 데모 시드: 모든 구독에 `streakStartedAt = startedAt`(안 넣으면 기본값 now라 전부 1일째가 됨), minnie(420일)·sora(380일)는 `1년+`.
- 테스트: `streak.spec.ts`(단계·배지·다음 단계·글자 세기), `messages.service.spec`(100자/300자 한도·태국어), `subscriptions.service.spec`(23시간 이어짐·25시간 처음부터),
  앱 `reply-length.test.ts`, e2e 답장 단계에 `N/100` 확인.

## 데모 접속 링크 자동 검사 거르기 (2026-10-29)

- `backend/src/demo/automated-client.ts` `automatedReason({ ip, userAgent, automationHint, timeZone })` → 이유 문자열 | null. IP는 `node:net` `BlockList`
  (Meta AS32934·Google 크롤러/사용자 요청 fetcher·LINE AS38631 대역, IPv4-mapped IPv6 처리), UA는 봇 이름 정규식(인앱 브라우저 Instagram·Line·KAKAOTALK은 제외),
  `automationHint`(웹 `navigator.webdriver` → 헤더 `X-Client-Automation: 1`), `timeZone`(헤더 `X-Client-TZ`, UTC 계열이면 자동).
- `ClientInfo`에 `automationHint?`·`timeZone?` 추가(`clientInfoFromRequest`) — `AccessLog`엔 칸이 없어서 `withoutAutomationSignals`로 빼고 저장.
- 스키마(`20261029130000_demo_access_automated`): `DemoAccessEvent.automated String?`(이유), `timeZone String?`.
- `DemoAccessService.record`: 자동이면 `markSeen`·`markRoleSeen`·`notify`를 건너뛰고 이벤트 줄만(`newVisit false`, 한 시간 한 줄 규칙). 사람이면 예전대로 +
  `humanSeen` — 지난 LOGIN/newVisit 줄 중 자동 검사(저장된 이유 또는 IP·UA로 재판단)가 섞였을 때만 첫 접속·N번째를 사람 줄로 다시 셈.
- `list()`: groupBy 대신 LOGIN/newVisit 줄을 읽어 JS로 셈 — `roleCounts`(사람만)·`automatedCount`·`firstHumanSeenAt`. `events()`: `automated`를 재판단해서 내려줌(UA는 안 내려줌).
- 앱: `api-client.ts` 헤더 2개, 운영자 `admin/demo-codes.tsx` 요약 줄("링크 자동 검사 N번(메일 안 보냄)", 자동만 있으면 "아직 안 들어옴")·기록 줄 `[자동 검사 · 이유]`·시간대.
- 테스트: `demo-access.service.spec`(봇 5종 — Meta IP·Google IPv4-mapped·봇 UA·webdriver·UTC는 메일·요약 없음, 인스타 인앱+태국 시간대는 사람, 예전 Meta 줄만 있던 코드의
  첫 사람 접속은 "첫 접속", 목록·기록 표시). 로컬 서버에서 봇 UA+UTC / webdriver 로그인 → 메일 없음·자동 2, 사람 로그인 → "첫 접속" 로그 확인.
- **보강(같은 날)**: `patternReason(row, neighbors)` — 다른 `codeId`에 `SHARED_IP_WINDOW_MS`(2h) 안 같은 IP → "여러 소속사 코드에 같은 IP", 같은 코드에
  60초 안 서로 다른 IP 2개·3분 안 3개(그 줄이 들어가는 아무 창) → "짧은 시간에 여러 IP". IP 표에 `152.233.0.0/16`(소유자 미확인 검사 서버)을 넣었다가 같은 날 뺌 — FAYMAY 실제 접속이 같은 대역이었음(소유자 모르는 대역은 넣지 않고 패턴으로만).
  `record`: IP·UA 판단 다음 직전 `PATTERN_WINDOW_MS` 기록과 패턴 판단 → 자동이면 기록만. 사람이면 알림을 `DEMO_ALERT_DELAY_SECONDS`(기본 120) 뒤로
  미뤄 앞뒤 기록으로 다시 판단 → 자동이면 그 이벤트에 `automated` 저장하고 메일 안 보냄(`setTimeout(...).unref()` — 재시작 땐 메일 빠짐).
  `withAutomated(rows)`: 저장된 이유 → IP·UA → 패턴(앞뒤 창의 모든 코드 기록) 순으로 `list`·`events`·`humanSeen`이 같이 씀.

## 웹 링크 미리보기 태그 (2026-11-16)

- 웹은 SPA(`web.output: 'single'`)라 `dist/index.html`이 거의 비어 있음 — 미리보기 봇(LINE·Facebook·Slack 등)은 JS를 실행하지 않아
  `<title>`(=`app.config.ts` `name`, 개발 빌드는 `Toffee Dev`)과 `<noscript>` 문구로 카드를 만들었음.
- `app/scripts/web-meta.mjs`(`npm run build:web`에서 `expo export` 뒤 실행)가 `<title>`, `description`, `og:*`, `twitter:*`를 넣고 `<noscript>`를 설명 문구로 바꿈.
  다시 실행해도 같은 태그가 겹치지 않음. 대표 이미지 `app/public/og-image.png`(public → dist 복사), 절대 주소는 `EXPO_PUBLIC_WEB_URL` 또는 `https://demo.toffeechat.app`.
- 화면별 다른 카드(예: 아티스트 페이지마다 다른 이미지)가 필요해지면 정적 태그로는 안 됨 — Cloudflare Pages Functions로 봇 요청에만 HTML을 바꾸는 방식을 검토.

## 소속사 폰 화면 개선 (2026-11-24)

- 라우트: `app/console/(tabs)/index.tsx`는 `useWideLayout()`이면 `AgencyDashboardScreen`(PC 첫 화면 그대로), 아니면 `ConsoleOverview`
  (`components/console-overview.tsx`). 대시보드는 `(tabs)/dashboard.tsx`(PC에서 열면 `/console`로 Redirect), 정산 요약 탭 `(tabs)/earnings.tsx`
  (PC면 `/console/settlements`로), 스택 `console/settlements.tsx`는 좁으면 `/console/earnings`로. 설정 탭은 `href: null` + `headerRight` 톱니
  (`components/console-header-actions.tsx`). `wide-shell.tsx` `activeConsoleItem`에 dashboard·earnings 추가.
- 대시보드 압축: 측정 폭 < 700이면 `components/console-compact.tsx`(`CompactKpis`·`TrendSwitcher`·`RankSwitcher`·`AudienceCompact`). `KpiCard`에 `large`.
  `TrendChart` 날짜 눈금: 마지막 날짜가 오른쪽 끝에 맞춰 20px 밀리므로 앞 눈금과 64px 이상 떨어진 것만(예전 44 — 폰에서 겹침).
- 작은 그래프 `components/console-mini-charts.tsx`: `Donut`, `AreaLine`(구독 중 흐름 = 오늘 구독 수에서 날마다 new − cancel을 거꾸로 뺌), `GroupedBars`, `FlowBars`, `PageDots`.
- 정산 요약 `components/settlement-summary.tsx` — `useSettlement(month, { anyPlatform: true })`(표는 여전히 웹 전용 `enabled`). 응답 `agencies[].nextShare`
  (`share-rates.ts` `nextShareChange`: 이 달 이후 이력 중 이 달 비율과 다른 첫 줄, `percent null` = 기본값) — 선택 필드라 옛 앱 호환.
- 데모 역할 보기 `lib/demo-switch.ts`: 저장된 입장 코드로 `POST /auth/dev-login`(팬·아티스트 데모 이메일) → `queryClient.clear()` → `login()`.
  "바꿔 보는 중"(`toffee_demo_view_as`)은 preference-storage + `useSyncExternalStore`, 로그인 화면에서 직접 들어오면 `clearDemoViewAs()`.
  띠 `components/demo-view-frame.tsx`는 `_layout.tsx` Stack을 감싸고 아래 화면엔 `SafeAreaInsetsContext`로 top 0을 넘김. 데모 판단 `useIsDemoAccount()`
  = `SHOW_DEV_LOGIN && me.email`이 `@toffee.demo`. 접속 기록의 역할 수는 서버가 로그인 사용자 역할로 세므로 따로 손대지 않음.
- PC로 이어 보기 `components/pc-continue-sheet.tsx`: 데모면 `${웹}/?demo=코드&as=agency&lang=…`, 아니면 웹 주소만. `expo-clipboard` 복사, 공유는 앱 `Share`·웹 `navigator.share`(없으면 버튼 숨김).
- 데모 시드: `demo-seed.ts`에서 데모 소속사 `AgencyShareRate` 70%(오늘 기준 3달 전 달부터)·60%(그 12개월 뒤). 새벽 초기화마다 다시 계산.


## 2026-11-24 점검 5차에서 바뀐 구현 규칙

- **정산 배분율 달**: `SWITCH_CREDIT`과 `SWITCH_CARRY` 줄 모두 `switchOfChargeId`를 따라 원래 결제 달의 배분율을 씀. 가리키는 결제가 다시
  `SWITCH_CARRY`면 이월이 아닌 결제가 나올 때까지(최대 10단계) 거슬러 올라감(`settlements.service.ts` `rateMonthOf`).
- **dev-login**: `DEV_LOGIN_CODE`가 있는 서버에서 운영자 코드가 아닌 로그인은 `DEMO_LOGIN_DOMAINS`(`@toffee.demo`, `@toffee.test`)만.
- **스토어 PAID 알림 + 탈퇴 계정**: 결제 기록(`ledger.record`)만 하고 `upsertStorePurchase`·acknowledge는 안 함, `AdminAlertService` REFUND 알림.
- **예약 작업 실패**: `@Cron` 안에서 잡아 넘기는 오류는 Sentry Nest 연동이 못 봄 → catch에서 `captureException(error, { tags: { job } })`.
  밖으로 던지는 오류는 연동이 잡음.
- **소속사 이동**: `assignActor` 트랜잭션 첫 줄에서 `SELECT … FROM "Actor" … FOR UPDATE`(같은 배우 동시 변경 직렬화, 스키마 변경 없음).
- **앱 토큰 갱신**: 모듈 변수(`lastTokenRefreshAt`)가 웹 새로 고침마다 0이 되므로 JWT `iat`가 12시간 안이면 건너뜀(기기 시계가 5분 넘게
  늦어 iat가 미래면 무시하고 갱신).
- **데모 역할 바꾸기**: `login()` 성공 → `queryClient.clear()`·`resetSessionState()` → viewAs 저장 → 앞 토큰으로 `/auth/logout`(기다리지 않음).
  viewAs는 `onSessionReset`에도 등록(로그아웃 때 지움, 역할 바꾸기 중엔 건너뜀).
- **요청 제한 저장소**(같은 날 이어서): `ThrottlerModule.forRootAsync`가 `ThrottlerStoreModule`의 `PrismaThrottlerStorage`를 씀. 키는 throttler가 만든
  해시 그대로 `RateLimitHit.key`, 고정 창(ttl) 카운트 + `blockedUntil`. 요청마다 쿼리 1~2개가 늘어남(한도 넘을 때만 2개). `@Cron`은 `common/lifecycle/cron.js`.
- **의존성 overrides**: backend `effect`(Prisma CLI 고정 3.20.0 취약), `rimraf`·`uuid`(firebase-admin → google-gax·gaxios). app `shell-quote`·`node-forge`·`re2js`·
  `source-map-js`·`@grpc/grpc-js`·`decode-uri-component@0.5.0`. 상위 패키지가 고치면 지울 것(월간 점검 때 `npm ls`로 확인).
- **Firebase 시작(2026-12-11)**: SDK 58 AppDelegate엔 RNFB 플러그인이 `FirebaseApp.configure()`를 못 넣음 → `plugins/with-firebase-configure.js`가 넣음(빠지면 앱 시작 즉시 종료). RNFB가 SDK 58을 지원하면 되돌릴 것.
- **Expo SDK 58(같은 날)**: iOS는 SceneDelegate 구조 — 소셜 로그인 콜백은 `plugins/with-social-login-urls.js`가 AppDelegate `application(_:open:options:)`에 넣음
  (LINE 라이브러리 플러그인 대신, Kakao·Naver 플러그인의 AppDelegate 수정은 실패해도 우리 것이 대신). 새 네이티브 플러그인을 넣으면 preview env로
  복사본 `expo prebuild --clean`을 돌려 AppDelegate를 눈으로 확인할 것. 잠금 파일을 처음부터 다시 만들 땐 npm 11로 만들고 npm 10 `npm install`로 맞춘 뒤 `npm ci` 확인.

## 디저트랩 서비스 연결 — 검볼 "토피로 로그인" (2026-10-28)

- 모듈 `src/partners/` — `partner-clients.ts`(환경 변수 `<PARTNER>_OAUTH_CLIENT_ID/SECRET/REDIRECT_URIS`, 비밀값은 sha256 후 timingSafeEqual, 돌아갈 주소는 정확히 일치),
  `partner-subscriptions.ts`(순수 함수 `fullMonthsBetween`·`summarize`), `partners.service.ts`, `partners.controller.ts`.
- 표 `PartnerLink(userId, partner, sub unique, consentedAt, revokedAt, lastUsedAt, codeHash unique, codeExpiresAt, codeChallenge, codeRedirectUri)`, `@@unique([userId, partner])`.
- API: (로그인) `GET partners/:clientId/preview?redirectUri=`, `POST partners/authorize {clientId, redirectUri, state, codeChallenge}` → `{redirectTo}`(코드 60초, 해시만 저장),
  `GET me/partner-links`, `DELETE me/partner-links/:partner` / (서비스 서버, @Public + 본문의 clientId·clientSecret) `POST partners/token {code, codeVerifier, redirectUri}` → `{sub, nickname, email, emailVerified, locale}`(emailVerified는 아래 2026-11-25)
  (코드는 맞든 틀리든 한 번 보면 지움, 비밀값이 틀리면 코드는 그대로), `POST partners/subscriptions {sub, artistIds≤20}` → `{artists: {[id]: summary}}`(끊겼으면 404 `LINK_REVOKED`, 정지·차단 계정은 전부 inactive),
  `POST partners/revoke {sub}`.
- 코드 교환은 `updateMany({ id, codeHash })` count 1일 때만 통과(2026-12-01 점검 6차 — 읽고 지우는 사이 조건이 없어 동시에 두 번 교환하면 둘 다 성공했음).
  탈퇴(`deleteAccount`)하면 그 회원의 연결을 모두 revoke.
- 구독 요약: 방 = 아티스트 개인방 + `CoupleMember.memberId = 아티스트`인 커플방, 열린 `Subscription`(cancelledAt null)의 가장 이른 `streakStartedAt` 기준 꽉 찬 개월(2026-11-25부터 — 만료 뒤 24시간 안 재구독은 이어짐, 그 뒤 재구독은 0부터).
- **2026-11-25 main 반영 때 바꾼 것**: 마이그레이션 폴더를 `20261125120000_partner_links`로(최신 `20261124120000_rate_limit_hits` 뒤 — 10-28 날짜 그대로면 이미 적용된 10-29·11-24보다 앞 순서가 됨).
  `token` 응답에 `emailVerified`(검볼 보안 점검 요청 — 검볼은 true일 때만 같은 이메일 계정과 자동 연결): `emailVerified(email, _count.authIdentities)` = 이메일이 있고 `AuthIdentity`가 1개 이상.
  `findOrCreateUser`는 제공자가 확인한 이메일만 `User.email`에 저장하므로(네이버·LINE은 저장 안 함) 소셜 연결이 있으면 확인된 이메일, dev-login·시드·스모크 계정은 false.
  서버 간 오류 코드 `PARTNER_INVALID_CLIENT`(401)·`PARTNER_INVALID_GRANT`(400)·`LINK_REVOKED`(404)를 `ERROR_MESSAGES`에 등록 — 예전 `{ code: 'LINK_REVOKED' }`는 표에 없어서
  `LocalizedExceptionFilter`가 `NOT_FOUND`로 바꿔 버려 검볼이 연결 끊김을 알아채지 못했음(검볼 `ToffeeClient`는 404 + `LINK_REVOKED`만 봄).
  `checkEnv`: `GUMBALL_OAUTH_*` 셋 다 비면 아무 말 없음(꺼짐), 일부만·비밀값 32자 미만·주소 형식 아님은 경고만(운영에서도 오류로 멈추지 않음).
- 앱: `app/connect/[clientId].tsx`(파라미터 redirect_uri·state·code_challenge·code_challenge_method=S256), `lib/partner-connect.ts`(로그인 전 주소 기억), AuthGate가 `connect`를 로그인 전 허용 +
  온보딩 끝난 뒤 기억한 주소로, `app/settings/connected.tsx`. 오류 코드 `PARTNER_INVALID_REQUEST`(9개 언어).
- 검볼 쪽 구현은 `toffeechat/gumball` `backend/src/toffee/*`·`auth/toffee-auth.controller.ts`(구독 요약을 Redis에 60초만, DB엔 sub만).

## 2026-12-01 점검 6차에서 바뀐 구현 규칙

- **운영자 소속사 목록 배분율**: `AdminAgenciesService.toResponse`가 사본 `Agency.revenueSharePercent` 대신 `currentPercents(ids)`(이번 달 이하
  `AgencyShareRate` 중 가장 늦은 줄, percent null = 기본값)를 씀. 이력이 없는 소속사만 사본. 사본은 이력을 고칠 때만 `syncCurrentShare`로 맞춰져서
  시드로 넣은 이력·달이 넘어가 시작된 예약 줄(창립 파트너 13개월째)을 반영하지 못했음. 정산 계산은 원래 이력 기준(`shareRateAt`).
- **탈퇴 → 연결된 서비스 끊기**, **파트너 코드 교환 1회 보장**: 위 "약관 동의·회원 탈퇴"·"검볼" 절.
- **서비스 서버 API 요청 제한(Q3, 12-02 사용자 결정 "10배로")**: `partners/partner-throttle.ts` `PartnerThrottle(name, partnerDefault, ipLimit)` — 라우트 단위
  `@Throttle`의 `limit`(함수)·`getTracker`로, 본문 `clientId`·`clientSecret`이 `authenticateClient`를 통과하면 tracker `partner:<이름>`·한도
  `PARTNER_RATE_LIMIT_<name>`(기본 token 600·subscriptions 6,000·revoke 600/분), 실패하면 `req.ip`·예전 한도(60·600·60). 저장소는 전역 `PrismaThrottlerStorage` 그대로.
  로컬 실서버로 확인: 틀린 비밀값 70번 → 60번 401 뒤 429, 같은 IP에서 맞는 비밀값 70번 → 429 없음.
- **데모 시드 오늘 결제(S14)**: `demo-seed.ts`가 fan3·fan4의 누가(Nougat) 구매를 시드 직전(오늘 0시 태국 이후로 고정)에 시작 → `fillMissing`이 이번 달 결제 2건을 만듦.
- **연결된 서비스 화면(A9)**: `settings/connected.tsx` `isPending` 스피너, `isError && !data`면 `EmptyState` + [다시 시도], 끊기 실패는 `showToast(connected.revokeFailed)`.
