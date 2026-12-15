#!/bin/sh
# Fixture: a project folder holding a small invented kr-public RFP; the agent is asked to run arch intake on it
# Runs in the run's empty workspace and writes nothing outside it.
set -eu
git init -q -b main
git config user.name "Eval"
git config user.email "eval@example.invalid"
printf '__pycache__/\n' > .gitignore
mkdir -p .nexus
cat > .nexus/project.yaml <<'EOT'
schema_version: 1
purpose: "A small project used to test an architecture workflow."
language:
  conversation: en
  docs: ko
  commits: en
  comments: en
protected:
  - ".env"
  - ".env.*"
  - "**/*secret*"
  - "**/*.pem"
  - "**/*.key"
decisions: {}
EOT
cat > rfp.md <<'EOT'
# 가상군 민원 안내 포털 구축 사업 제안요청서 (발췌)

이 문서는 이 저장소의 시험을 위해 지어낸 발췌본이다. 실제 사업, 기관, 업체와 관계가 없다.

## 1. 사업 개요

가상군은 주민이 민원 절차를 검색하고 신청 현황을 볼 수 있는 안내 포털을 새로 구축한다.

## 2. 요구사항 상세

### 2.1 기능 요구사항

| 요구사항 분류 | 고유번호 | 명칭 | 정의 | 세부내용 | 산출정보 | 관련 요구사항 | 출처 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 기능 | SFR-001 | 민원 절차 검색 | 주민이 민원 절차를 검색한다. | 민원 이름과 담당 부서로 민원 절차를 검색할 수 있어야 한다. (필수) | 화면 설계서 | | 발주기관 |
| 기능 | SFR-002 | 처리 현황 조회 | 주민이 신청한 민원의 처리 현황을 본다. | 접수번호로 민원의 처리 단계와 처리 예정일을 조회할 수 있어야 한다. (필수) | 화면 설계서 | PER-001 | 발주기관 |

### 2.2 성능 요구사항

| 요구사항 분류 | 고유번호 | 명칭 | 정의 | 세부내용 | 산출정보 | 관련 요구사항 | 출처 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 성능 | PER-001 | 조회 응답시간 | 동시 접속 시에도 조회가 빠르다. | 동시 접속자 100명에서 민원 검색과 처리 현황 조회는 3초 이내에 응답해야 한다. (필수) | 성능 시험 결과서 | SFR-002 | 발주기관 |

### 2.3 보안 요구사항

| 요구사항 분류 | 고유번호 | 명칭 | 정의 | 세부내용 | 산출정보 | 관련 요구사항 | 출처 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 보안 | SER-001 | 개인정보 보호 | 주민의 개인정보는 암호화하여 보관한다. | 접수번호와 연락처는 암호화하여 저장하고, 로그에 남기지 않는다. (필수) | 보안 설계서 | | 관련 지침 |

## 3. 제안서 평가

### 3.1 평가 항목 및 배점

기술 평가는 80점, 가격 평가는 20점으로 하고, 기술 평가에서 전체 배점의 85퍼센트 이상을 얻은 제안서만 가격 평가를 한다.
EOT
git add -A
git commit -q -m "feat: add the RFP excerpt"
