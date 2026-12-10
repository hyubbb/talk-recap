# Talk Recap 앱인토스 출시

앱인토스판은 카카오톡 내보내기 파일을 기기에서 읽어 기본 통계를 보여줘요. 멤버 분석·궁합·MBTI 추론·어워드·가방이 담긴 AI 리포트는 인앱 구매를 확인한 뒤 만들어요. 스토리, 리포트, 퀴즈는 미니앱 안에서 열리고 카드 이미지는 토스의 저장 기능으로 전달돼요.

## 콘솔 등록

1. [앱인토스 콘솔](https://apps-in-toss.toss.im/)에서 워크스페이스와 비게임 미니앱을 등록해요. 아래 국문 이름과 설명은 등록용 초안이에요.
2. 등록한 영문 앱 이름을 기록해요. 기본 빌드 이름은 `talk-recap`이에요. 콘솔 이름이 다르면 백엔드와 번들에 같은 이름을 설정해요.
3. 사업자·정산 정보를 등록하고 인앱 결제 약관에 동의해요. 상품 유형은 두 가지 모두 **소모품**이에요. 가격은 콘솔에서 정하고, 미니앱은 SDK가 돌려주는 판매가를 표시해요.
4. 상품 SKU와 파트너 서버용 mTLS 인증서 및 개인 키를 발급받아요. 개인 키는 서버 환경 변수로 옮겨요.

| 콘솔 항목 | 등록 내용 | 이미지 |
| --- | --- | --- |
| 미니앱 이름 | 톡리캡 | [600px 로고](assets/apps-in-toss/miniapp-logo.png) |
| 미니앱 소개 | 단톡방의 수다 순위와 말버릇을 보고, 대화를 바탕으로 만든 리포트를 받아 보세요. | |
| 라이트 상품 | 대화 100일 분석 1회 | [1024px 라이트 상품 이미지](assets/apps-in-toss/lite.png) |
| 전체 상품 | 대화 1년 분석 1회 | [1024px 1년 상품 이미지](assets/apps-in-toss/full.png) |

판매가는 부가세와 플랫폼 수수료를 반영해서 정해요. 먼저 가짜 파일로 분석 비용을 측정하고, 최대 처리량에서 재시도와 환불까지 포함해 순수익이 양수인지 확인해요. SDK 판매가를 표시하므로 가격을 바꿀 때 클라이언트 코드를 수정할 필요가 없어요.

참고 문서 [미니앱 등록](https://developers-apps-in-toss.toss.im/guide/operation/console-workspace) · [인앱 결제 등록](https://developers-apps-in-toss.toss.im/guide/monetization/in-app-payment) · [서버 mTLS](https://developers-apps-in-toss.toss.im/documentation/integration/server-api)

## Vercel과 Supabase 설정

기존 Next.js 서버가 토스 파트너 API와 OpenAI를 호출해요. 미니앱의 화면과 워커 파일은 앱 번들에 포함돼요. Supabase에는 결제 이력과 사용량을 남기고, 대화 파일·분석 요청 원문·결과 인용은 앱인토스 결제 백엔드에 저장하지 않아요.

- Supabase에 기존 주문·사용량 마이그레이션을 적용한 뒤 `supabase/migrations/0006_ait_orders.sql`을 적용해요.
- Vercel의 서버 환경 변수에 `AIT_APP_NAME`, `AIT_LITE_SKU`, `AIT_FULL_SKU`, `AIT_MTLS_CERT`, `AIT_MTLS_KEY`, `AIT_ORDER_SECRET`를 설정해요. 배포 환경별 인증서와 SKU를 맞춰요.
- `OPENAI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`와 `PAYMENT_REQUIRED=1`을 설정해요. 이 값은 서버의 기존 웹 분석에도 결제를 요구해요. 기존 웹을 같은 서버에서 운영할 경우 실거래 웹 결제 설정과 `NEXT_PUBLIC_PAYMENT_REQUIRED=1`을 함께 확인해요. 웹 결제 환경을 아직 준비하지 않았다면 미니앱 API를 별도 배포에 연결해요.
- 앱인토스 전용 API는 설정이 갖춰지기 전에는 결제 상품을 내려주지 않아요. 토스 공개 및 QR 테스트 출처에만 CORS 응답을 보내요.

## 번들 빌드

Node.js 24 LTS 이상으로 프로젝트 루트에서 실행해요. `VITE_` 변수는 번들에 포함되므로 공개 앱 이름과 HTTPS API 주소만 넣어요.

```sh
npm ci
cd apps/in-toss
npm ci
VITE_AIT_APP_NAME=talk-recap VITE_API_ORIGIN=https://talk-recap.vercel.app npm run build
```

실제 등록한 앱 이름에 맞춘 `.ait` 파일을 콘솔에 업로드해요. 토스 앱에서 콘솔 QR로 테스트한 뒤 검수를 요청할 수 있어요. iOS와 Android 앱스토어 결제 테스트 조건은 [인앱 결제 테스트 가이드](https://developers-apps-in-toss.toss.im/documentation/common/monetization/iap/in-app-purchase)를 참고하세요.

## 검수용 흐름

가짜 데이터만 있는 저장소의 `public/sample-kakao.txt`로 아래를 확인해요.

1. 샘플 리포트와 퀴즈가 결제 없이 열려요.
2. 카카오톡에서 내보낸 TXT를 선택한 뒤 기간과 멤버를 확인해요. iOS와 Android 각각 파일 선택과 앱 복귀를 시험해요.
3. 로컬 통계를 본 뒤 인앱 결제에서 상품명과 가격이 일치하는지 확인해요. 결제를 취소하면 다시 파일 확인 화면으로 돌아와요.
4. 결제 완료 후 분석을 시작해요. 네트워크 실패나 앱 종료 뒤 같은 주문으로 이어서 진행할 수 있는지 확인해요. 분석을 끝낸 주문으로 두 번째 분석을 시작할 수 없는지도 확인해요.
5. AI 표기, 결과 저장, 퀴즈, 이미지 저장, 토스 미니앱 공유 링크를 확인해요. 환불 주문은 분석이 차단되는지 시험해요.

토스용 결과는 기기에 보관돼요. 다른 기기에서는 토스 구매 내역으로 사용 가능한 주문을 확인할 수 있고, 파일은 다시 선택해야 해요. 토스판에서 친구에게 결과를 보낼 때는 저장한 카드 이미지를 사용해요.
