const PAPER_MM: Record<string, { width: number; height: number }> = {
  A3: { width: 297, height: 420 },
  A4: { width: 210, height: 297 },
  A5: { width: 148, height: 210 },
  B4: { width: 250, height: 353 },
  B5: { width: 176, height: 250 },
  Letter: { width: 215.9, height: 279.4 },
  Legal: { width: 215.9, height: 355.6 },
}

// QualityListPrintTemplate.vue 인쇄 스타일과 맞춘 높이(px)
const TITLE_ROW_PX = 26
const HEADER_ROW_PX = 31
const MIN_BODY_ROW_PX = 34
const SAFETY_PX = 10
const MM_TO_PX = 96 / 25.4
const ROWS_PER_PAGE = 15

export interface QualityListPageSizes {
  first: number
  next: number
  rowHeight: number
}

export interface QualityListPageOptions {
  pageSize?: string
  landscape?: boolean
  scaleFactor?: number
  marginMm?: number
  applyScale?: boolean
}

export function qualityListPageSizes(options: QualityListPageOptions = {}): QualityListPageSizes {
  const paper = PAPER_MM[options.pageSize ?? 'A4'] ?? PAPER_MM.A4
  const paperHeight = options.landscape === false ? paper.height : paper.width
  const margin = options.marginMm ?? 6
  const scale = options.applyScale ? Math.max(0.1, Number(options.scaleFactor ?? 100) / 100) : 1
  const usable = ((paperHeight - margin * 2) * MM_TO_PX) / scale - HEADER_ROW_PX - SAFETY_PX
  const rowHeight = Math.max(MIN_BODY_ROW_PX, Math.floor((usable - TITLE_ROW_PX) / ROWS_PER_PAGE))
  return { first: ROWS_PER_PAGE, next: ROWS_PER_PAGE, rowHeight }
}

export function chunkQualityListPages<T>(items: T[], sizes: QualityListPageSizes): T[][] {
  if (items.length === 0) return [[]]
  const pages: T[][] = [items.slice(0, sizes.first)]
  for (let offset = sizes.first; offset < items.length; offset += sizes.next) {
    pages.push(items.slice(offset, offset + sizes.next))
  }
  return pages
}

export function qualityListPageOffset(pageIndex: number, sizes: QualityListPageSizes) {
  if (pageIndex <= 0) return 0
  return sizes.first + (pageIndex - 1) * sizes.next
}
