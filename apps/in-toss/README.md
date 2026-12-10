# Talk Recap · Apps in Toss

토스 WebView용 Vite CSR 앱이에요. 기존 파서/Web Worker, 멤버·기간 편집, 통계, 분석 실행, 리포트·스토리·퀴즈를 함께 써요. React 서버나 Next 페이지는 번들에 포함하지 않아요.

## 실행

Node 24 이상에서 저장소 루트 의존성과 이 패키지 의존성을 설치해요.

```sh
npm ci
npm --prefix apps/in-toss ci
npm --prefix apps/in-toss run dev
npm --prefix apps/in-toss test
npm --prefix apps/in-toss run build
```

`build`는 타입 검사 → Vite → `ait build` 순서로 실행해요. 결과는 `apps/in-toss/dist/`와 `apps/in-toss/<appName>.ait`예요. 업로드나 배포는 자동으로 하지 않아요.

## 공개 설정

- `VITE_API_ORIGIN`: 기본 `https://talk-recap.vercel.app`. 원문 분석·지급 확인용 HTTPS API origin이에요. 모든 분석은 `/api/ait/analyze`만 사용해요.
- `VITE_AIT_APP_NAME`: 기본 `talk-recap`은 **콘솔 등록 전 임시 이름**이에요. 콘솔에서 실제 이름을 받은 뒤 빌드 명령의 환경변수로 지정해요. 공유 딥링크와 `.ait` 설정에 같은 값을 사용해요.

```sh
VITE_AIT_APP_NAME=실제앱이름 VITE_API_ORIGIN=https://실제-api.example npm --prefix apps/in-toss run build
```

Vite의 `.env.local`만 바꾸면 `ait build`의 Node 설정에 자동 전달되지 않으므로 appName은 위처럼 명령 환경변수로 넘겨요. 서버 키·인증서·OpenAI 키는 이 패키지에 넣지 않아요.

## 결제와 복구

1. 서버 `/config`의 준비 상태·상품 SKU·한도와 `IAP.getProductItemList()`의 표시 가격을 확인해요.
2. 기존 pending/completed 주문을 복구하고 사용 가능한 구매가 있으면 새 결제를 막아요. 완료·환불·만료된 주문은 서버 판단을 따라요.
3. 원문을 가린 실제 구간으로 기간·멤버 수·이름 길이·구간당 400KB·상품 총량을 확인해요. 체크포인트를 기기 IndexedDB에 저장하고, 새 일회용 코드로 `/order/check`에서 mTLS 연결을 확인한 뒤 결제창을 열어요.
4. native `processProductGrant`에서 주문 ID를 먼저 기기에 남겨요. 새 일회용 코드로 `/order/grant`를 호출하고 분석 권한과 기기 체크포인트를 저장해야 `true`를 반환해요.
5. 성공 후 결제 증빙을 붙여 AI를 호출해요. 취소하면 AI를 호출하지 않아요. 미지급 주문은 서버 검증 후 `completeProductGrant`로 복구해요.
6. 결과가 기기에 저장된 뒤 `/order/complete`를 확인해요. 완료 요청이 실패하면 기기 기록을 유지하고 구매 복구에서 다시 확인해요.

이미 시작한 분석은 원래 파일·설정 체크포인트가 남아 있을 때만 이어가요. 체크포인트가 없으면 구매를 새 파일에 붙이지 않고 문의를 안내해요. 아직 사용하지 않은 구매는 파일을 다시 올려 사용할 수 있어요. 원문은 기기에만 임시 보관하고 분석 완료 시 기존 `finishPending` 경로가 삭제해요.

## 무료 화면·공유

- 로컬 숫자 통계와 미리 만든 가상 대화 샘플은 무료예요. 결제 없는 AI 실행 경로는 없어요.
- 로컬 개발은 SDK 3.x devtools를 사용해요. 서버 grant 검증을 우회하는 mock 결제 기능은 제공하지 않아요. 자동 테스트의 SDK mock은 테스트 파일에만 있어요.
- 카드 이미지는 `File.saveBase64`, 앱 추천은 `Share.createLink` + `Share.sendMessage`를 사용해요. `photos:write` 권한을 선언해요.
- 리포트와 퀴즈는 기기에 저장해요. 앱 추천 링크에는 리포트·인용을 넣지 않아요. 공개 리포트 공유·반박 투표는 이 번들에서 제공하지 않아요.

## 검증 범위

단위 테스트는 결제 성공/취소, 체크포인트 저장 실패, 서버 지급 실패 후 복구, 완료 주문 복구, 완료 확인 재시도, UTF8·구간·멤버·기간 한도를 검증해요. 브라우저에서는 모바일 화면의 홈·샘플·스토리·파일 업로드와 무료 통계를 확인해요. 콘솔 등록과 mTLS 발급 전에는 실제 토스앱 구매·이미지 권한 동작을 확인할 수 없어요. 콘솔 QR 테스트는 실제 과금일 수 있으므로 승인 없이 실행하지 않아요.
