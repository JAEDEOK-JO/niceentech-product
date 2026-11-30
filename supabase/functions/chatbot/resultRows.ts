// 조회 함수(chatbot_select)는 40줄까지만 돌려준다.
const ROW_LIMIT = 40
const TEXT_LIMIT = 12000

export function fitRows(data: unknown) {
  const rows = Array.isArray(data) ? data : []
  let count = rows.length
  let json = JSON.stringify(rows)
  while (json.length > TEXT_LIMIT && count > 1) {
    count -= 1
    json = JSON.stringify(rows.slice(0, count))
  }
  const partial = rows.length >= ROW_LIMIT || count < rows.length || json.length > TEXT_LIMIT
  return { json: json.slice(0, TEXT_LIMIT), partial }
}
