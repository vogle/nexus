# Requirements register: kr-public sample

Worked example for the invented RFP in rfp.md, made with the rules for kr-public in rfp-kinds.md. The RFP's ids are kept; the three items that have no id get generated ids.

| id | generated | source file | page or section | category | priority | statement | design requirement | reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| VL-ECR-001 | no | rfp.md | 2.1 시스템 장비 구성 요구사항 | 시스템 장비 구성 | 필수 | 서버 이중화. 포털 서버는 이중화한다. 웹 서버와 데이터베이스 서버를 각각 두 대 이상으로 구성하여 한 대가 멈추어도 서비스를 계속한다. | yes | |
| VL-SFR-001 | no | rfp.md | 2.2 기능 요구사항 | 기능 | 필수 | 도서 검색. 시민이 도서를 검색한다. 제목, 저자, ISBN으로 도서를 검색할 수 있어야 한다. | yes | |
| VL-SFR-002 | no | rfp.md | 2.2 기능 요구사항 | 기능 | 필수 | 도서 예약. 시민이 대출 중인 도서를 예약한다. 대출 중인 도서를 예약하고, 반납되면 알림을 받을 수 있어야 한다. | yes | |
| VL-PER-001 | no | rfp.md | 2.3 성능 요구사항 | 성능 | 필수 | 검색 응답시간. 동시 접속 시에도 검색이 빠르다. 동시 접속자 200명에서 도서 검색은 2초 이내에 응답해야 한다. | yes | |
| VL-INR-001 | no | rfp.md | 2.4 인터페이스 요구사항 | 인터페이스 | 선택 | 대출 반납 시스템 연계. 기존 시스템의 대출 현황을 읽는다. 기존 대출 반납 시스템의 REST 인터페이스로 회원의 대출 현황을 조회해야 한다. | yes | |
| VL-SER-001 | no | rfp.md | 2.5 보안 요구사항 | 보안 | 필수 | 통합 인증. 시민은 시의 통합 인증으로 로그인한다. 가상시 통합 인증 서비스로 로그인하고, 포털은 비밀번호를 저장하지 않는다. | yes | |
| R-1 | yes | rfp.md | 3.1 제안서 분량 및 형식 | 제안서 작성 요령 | | 제안서는 A4 용지로 50쪽 이내로 작성한다. | no | bidder instruction: how to write the proposal |
| R-2 | yes | rfp.md | 3.2 제출 방법 | 제안서 작성 요령 | | 제안서는 입찰 마감일 오후 2시까지 전자입찰 시스템으로 제출한다. | no | bidder instruction: how and when to submit the proposal |
| R-3 | yes | rfp.md | 4.1 평가 항목 및 배점 | 제안서 평가 | | 기술 평가는 80점, 가격 평가는 20점으로 하고, 기술 평가에서 전체 배점의 85퍼센트 이상을 얻은 제안서만 가격 평가를 한다. | no | evaluation-only: points and pass mark used to choose the bidder |
