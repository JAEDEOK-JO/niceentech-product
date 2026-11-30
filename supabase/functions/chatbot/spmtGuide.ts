// SPMT 자료(spmt_)의 화면 이름과 조회 규칙이다. 조회할 항목은 tableColumns.ts 에 둔다.
export const SPMT_LABELS: Record<string, string> = {
  spmt_item: 'SPMT 재고',
  spmt_stock_move: 'SPMT 입출고',
  spmt_partner: 'SPMT 거래처',
  spmt_bom: 'SPMT 제품 구성',
  spmt_sales_order: 'SPMT 주문',
  spmt_sales_order_line: 'SPMT 주문 품목',
  spmt_purchase_order: 'SPMT 발주',
  spmt_purchase_order_line: 'SPMT 발주 품목',
  spmt_tax_invoice: 'SPMT 세금계산서',
  spmt_build: 'SPMT 제작',
}

export const SPMT_SCREEN_RULES = `회사 구분
- 이름이 spmt_ 로 시작하는 자료는 SPMT, 그 밖의 자료는 나이스엔테크 자료다.
- 질문에 SPMT 가 있으면 spmt_ 자료만 조회한다. 나이스엔테크가 있으면 spmt_ 자료는 조회하지 않는다.
- 재고나 입출고를 물으면서 회사를 말하지 않거나 두 회사 전체라고 하면 나이스엔테크 입출고와 SPMT 자료를 함께 본다. 조회문 하나에서 union all 로 묶고, 각 select 의 첫 항목에 '나이스엔테크' 또는 'SPMT' 를 넣고 항목 수와 형식을 맞춘다.
- 생산계획표, 검수리스트처럼 나이스엔테크에만 있는 화면의 질문은 spmt_ 자료를 보지 않는다.

SPMT 재고와 입출고
- 품목, 품번, 현재고, 안전재고는 spmt_item 의 name, sku, quantity, safety_quantity 다. 현재고는 입출고를 더해서 계산하지 않는다.
- active 가 거짓인 품목은 사용 중지된 품목이다. 재고, 부족 재고, 품목 수를 물으면 active 가 참인 품목만 센다. 사용 중지 품목을 물을 때만 active 가 거짓인 품목을 본다.
- 부족 재고는 safety_quantity > 0 이고 quantity <= safety_quantity 인 품목이다.
- 단가는 unit_price(원)다. 재고 금액, 재고가 얼마치인지는 sum(unit_price * quantity) 로 계산한다. 단가가 0인 품목은 금액이 0으로 잡힌다고 함께 말한다.
- 입고와 출고는 spmt_stock_move 다. direction 이 in 이면 입고, out 이면 출고다. 품목 이름은 spmt_stock_move.item_id = spmt_item.id 로 join 한다.
- 입출고 날짜는 (created_at AT TIME ZONE 'Asia/Seoul')::date 로 비교한다.
- 수량은 단위 unit 이 다르면 더하지 않고 unit 으로 묶는다.
- SPMT 입출고 기록은 3개월이 지나면 지워진다. memo 가 '최초 재고'면 품목 등록 때 넣은 수량이고, '재고 조정:' 으로 시작하면 실사로 맞춘 수량이다.

SPMT 거래처
- SPMT 의 거래처, 상호, 사업자등록번호, 대표자, 담당자 질문은 spmt_partner 다. 나이스엔테크의 회사리스트 company_list 와 다른 자료다. 회사를 말하지 않은 회사나 현장 질문은 company_list 다.
- name 은 상호, business_number 는 하이픈 없는 10자리 사업자등록번호, representative 는 대표자, manager_name 과 manager_phone 은 담당자다.
- partner_type 이 sales 면 매출처, purchase 면 매입처, both 면 둘 다다. 매출처를 물으면 sales 와 both, 매입처를 물으면 purchase 와 both 를 본다.
- active 가 거짓인 거래처는 사용 중지다. 묻지 않으면 active 가 참인 거래처만 본다.
- po_send_method 는 매입처가 발주서를 받는 방법이다. email 이메일, fax 팩스, email_fax 이메일과 팩스 모두.
- 거래처의 계좌 정보와 사업자등록증 파일은 조회할 수 없다.

SPMT 주문·발주
- spmt_item 의 kind 가 part 면 부품(재고 관리), product 면 제품(칠러, 열교환기 등)이다. 부품 재고 질문은 kind 가 part 인 것만 본다. 제품도 완성품 재고(quantity)를 둘 수 있고, 제품의 unit_price 는 판매 단가, 부품의 unit_price 는 매입 단가이고 모두 부가세 포함이다.
- 제품 구성은 spmt_bom 이다. 제품 1개에 part_id 부품이 quantity 개 들어간다.
- 주문(수주)은 spmt_sales_order 와 spmt_sales_order_line 이다. partner_id 는 매출처다. status 는 draft 접수(자동 처리 전), ordered 준비 중(재고를 잡고 제작·발주까지 넘김), shipped 출고 완료, canceled 취소다. 주문 금액은 quantity * unit_price 합이다.
- 제작은 spmt_build 다. 부품으로 제품을 만드는 일이다. sales_order_id 가 있으면 그 주문용, 없으면 재고용이다. status 는 planned 제작 대기, done 제작 완료, canceled 취소다.
- 발주는 spmt_purchase_order 와 spmt_purchase_order_line 이다. partner_id 는 매입처다. status 는 draft 발송 전, sent 발송, partial 일부 입고, received 입고 완료, canceled 취소다. 남은 입고 수량은 quantity - received_quantity 다. spmt_purchase_order_source 에 연결된 발주는 주문 발주(주문 저장 때 자동으로 생김), 연결이 없는 발주는 일반 발주(소모품·공구·비품)다. spmt_purchase_order_line.item_id 가 null 이면 공구·비품처럼 품목 없이 item_name 과 unit 만 적은 줄이고, 입고해도 재고에 들어가지 않는다. spmt_item.consumable 이 true 인 부품은 소모품(테프론, 실리콘 등)으로, 제품 구성에 넣지 않고 안전재고로 관리한다.
- 세금계산서는 spmt_tax_invoice 다. direction 이 sales 면 매출(발행), purchase 면 매입(수취)이다. 합계는 supply_amount + tax_amount 다.`

export const SPMT_ANSWER_RULE = `조회 조건에서 spmt_ 로 시작하는 자료는 SPMT, 그 밖의 자료는 나이스엔테크 자료다. 첫 줄에 어느 회사 자료인지 쓴다. SPMT 입출고는 최근 3개월 기록만 있으므로 전체 기간이라고 쓰지 않는다.`
