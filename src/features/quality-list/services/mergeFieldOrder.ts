function trimmedValues(values: string[]) {
  return values.map((value) => value.trim()).filter(Boolean)
}

function smallestNumber(value: string) {
  const numbers = value.match(/\d+/g)
  if (!numbers?.length) return Number.POSITIVE_INFINITY
  return Math.min(...numbers.map((number) => Number(number)))
}

const compact = (value: string) => value.replace(/\s+/g, '')

// 쉼표로 나눈 값들을 띄어쓰기만 다른 것까지 하나로 합친다.
function uniqueParts(values: string[], clean: (part: string) => string = (part) => part) {
  const seen = new Set<string>()
  const parts: string[] = []
  for (const value of trimmedValues(values)) {
    for (const raw of value.split(',')) {
      const part = clean(raw.trim()).trim()
      if (!part || seen.has(compact(part))) continue
      seen.add(compact(part))
      parts.push(part)
    }
  }
  return parts
}

export function joinSortedDrawingNos(values: string[]) {
  return uniqueParts(values, (part) => part.replace(/\s*\(\d+\)$/, ''))
    .sort((left, right) => {
      const byNumber = smallestNumber(left) - smallestNumber(right)
      if (byNumber !== 0) return byNumber
      return left.localeCompare(right, 'ko', { numeric: true })
    })
    .join(', ')
}

// "지상3층 B존", "지상3층 C존"처럼 앞부분이 같으면 "지상3층 B존, C존"으로 줄인다.
export function joinSortedAreas(values: string[]) {
  const seen = new Set<string>()
  const parts = trimmedValues(values).filter((value) => {
    if (seen.has(compact(value))) return false
    seen.add(compact(value))
    return true
  })
  parts.sort((left, right) => left.localeCompare(right, 'ko', { numeric: true }))
  const groups: { prefix: string; tails: string[] }[] = []
  for (const part of parts) {
    const index = part.includes(',') ? -1 : part.lastIndexOf(' ')
    const prefix = index > 0 ? part.slice(0, index) : ''
    const tail = index > 0 ? part.slice(index + 1) : part
    const last = groups[groups.length - 1]
    if (prefix && last && compact(last.prefix) === compact(prefix)) last.tails.push(tail)
    else groups.push({ prefix, tails: [tail] })
  }
  return groups
    .map((group) => (group.prefix ? `${group.prefix} ${group.tails.join(', ')}` : group.tails.join(', ')))
    .join(', ')
}
