import { drawingQuantityMarks } from '@/features/main/drawing-quality/drawingQuantityMarks'
import { getWeldingInspectorClass } from '@/utils/productionStatus'
import { formatPositiveDecimal } from '@/features/main/productionPlanNumbers'

export const qtyColumnWidth = 60
export const statusColumnWidth = 55
export const areaColumnWidth = 300

const formatPlanDate = (value, includeYear = false) => {
  const raw = String(value ?? '').trim()
  if (!raw) return ''

  const isoMatched = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (isoMatched) {
    const [, year, month, day] = isoMatched
    return includeYear ? `${year.slice(2)}.${month}.${day}` : `${month}.${day}`
  }

  const dotYearMatched = raw.match(/^(\d{2})\.(\d{1,2})\.(\d{1,2})(?:\s+\d{2}:\d{2})?$/)
  if (dotYearMatched) {
    const [, year, month, day] = dotYearMatched
    const monthDay = `${String(month).padStart(2, '0')}.${String(day).padStart(2, '0')}`
    return includeYear ? `${year}.${monthDay}` : monthDay
  }

  const dotMonthMatched = raw.match(/^(\d{1,2})\.(\d{1,2})$/)
  if (dotMonthMatched) {
    const [, month, day] = dotMonthMatched
    return `${String(month).padStart(2, '0')}.${String(day).padStart(2, '0')}`
  }

  return raw
}

const formatDrawingDate = (value, includeYear = false) => formatPlanDate(value, includeYear)
const formatStatusDate = (value, includeYear = false) => formatPlanDate(value, includeYear)
const formatShortFullDate = (value, includeYear = false) => formatPlanDate(value, includeYear)

export const tableColumns = [
  { label: '도번', key: 'initial', align: 'center', width: 80 },
  { label: '배포일', key: 'design_distributed', align: 'center', width: 65 },
  { label: '도착일', key: 'delivery_due_date', align: 'center', width: 65 },
  { label: '담당', key: 'name', align: 'center', width: 55 },
  { label: '회사명', key: 'company', align: 'center', width: 120 },
  { label: '현장명', key: 'place', align: 'center', width: 170 },
  { label: '구역명', key: 'area', align: 'center', width: areaColumnWidth - 15 },
  { label: '생산', key: 'worker_t', align: 'center', width: statusColumnWidth },
  { label: '나사', key: 'worker_nasa', align: 'center', width: statusColumnWidth },
  { label: '메인', key: 'worker_main', align: 'center', width: statusColumnWidth },
  { label: '용접', key: 'worker_welding', align: 'center', width: statusColumnWidth },
  { label: '헤드', key: 'head', align: 'center', width: qtyColumnWidth },
  { label: '홀', key: 'hole', align: 'center', width: qtyColumnWidth },
  { label: '그루브', key: 'groove', align: 'center', width: qtyColumnWidth },
  { label: '메이커', key: 'inch', align: 'center', width: qtyColumnWidth + 15 },
  { label: '중량', key: 'weight', align: 'center', width: qtyColumnWidth },
  { label: '비고', key: 'memo', align: 'center', width: 310 },
  { label: '도면', key: 'drawing', align: 'center', width: 40 },
]

const stageMeta = {
  marking_weld_a: { field: 'marking_weld_a_status' },
  marking_weld_b: { field: 'marking_weld_b_status' },
  marking_laser_1: { field: 'marking_laser_1_status' },
  marking_laser_2: { field: 'marking_laser_2_status' },
  nasa: { field: 'nasa_status' },
  beveling: { field: 'beveling_status' },
  main_work: { field: 'main_status' },
}

export const normalizeStageStatus = (value) => {
  const raw = String(value ?? '').trim()
  if (raw.includes('작업중')) return '작업중'
  if (raw.includes('작업완료')) return '작업완료'
  if (!raw || raw === '없음' || raw === '작업전') return '작업전'
  return raw
}

const workerColumnMeta = {
  worker_t: { statusField: 'worker_t', timeField: 'worker_t_time', finalTimeField: 'worker_t_time_final' },
  worker_nasa: { statusField: 'worker_nasa', timeField: 'worker_nasa_time', finalTimeField: 'worker_nasa_time_final' },
  worker_main: { statusField: 'worker_main', timeField: 'worker_main_time', finalTimeField: 'worker_main_time_final' },
  worker_welding: { statusField: 'worker_welding', timeField: 'worker_welding_time', finalTimeField: 'worker_welding_time_final' },
}
const workerEmptySourceFields = {
  worker_t: ['marking_weld_a_status', 'marking_weld_b_status', 'marking_laser_1_status', 'beveling_status'],
  worker_main: ['marking_laser_2_status', 'main_status'],
  worker_welding: ['welding_status'],
}
const isNoneLikeStatus = (value) => {
  const raw = String(value ?? '').trim()
  return !raw || raw === '없음' || raw === '작업전' || raw === '작업지시'
}
const hasAllWorkerSourcesNone = (row, key) => {
  const fields = workerEmptySourceFields[key]
  if (!fields) return false
  return fields.every((field) => isNoneLikeStatus(row?.[field]))
}

const getWorkerDisplayInfo = (row, key, options = {}) => {
  const meta = workerColumnMeta[key]
  if (!meta) return null

  const rawStatus = String(row?.[meta.statusField] ?? '').trim()
  const status = normalizeStageStatus(rawStatus)
  const finalTime = String(row?.[meta.finalTimeField] ?? '').trim()
  const completedTime = String(row?.[meta.timeField] ?? '').trim()
  const includeYear = Boolean(options.includeYear)

  if (rawStatus === '출하완료' && finalTime) {
    return { text: formatStatusDate(finalTime, includeYear), tone: '출하완료' }
  }
  if (status === '작업완료' && completedTime) {
    return { text: formatStatusDate(completedTime, includeYear), tone: '작업완료' }
  }

  // worker 필드 자체가 없음/빈값일 때만 소스 stage 기준으로 없음 판단
  if ((!rawStatus || rawStatus === '없음') && hasAllWorkerSourcesNone(row, key)) {
    return { text: '없음', tone: '없음' }
  }

  return { text: formatPlanDate(rawStatus, includeYear), tone: rawStatus || status || '작업전' }
}

export const getCellText = (row, key, options = {}) => {
  const stage = stageMeta[key]
  if (stage) return normalizeStageStatus(row?.[stage.field])
  if (Object.hasOwn(workerColumnMeta, key)) {
    return getWorkerDisplayInfo(row, key, options)?.text ?? ''
  }
  if (key === 'design_distributed') {
    return formatDrawingDate(row?.drawing_date, Boolean(options.includeYear))
  }
  if (key === 'delivery_due_date') {
    return formatShortFullDate(row?.delivery_due_date, Boolean(options.includeYear))
  }
  if (key === 'drawing') {
    if (Boolean(row?.is_drawing)) return '있음'
    return '없음'
  }
  if ((key === 'head' || key === 'hole' || key === 'groove') && Number(row?.[key] ?? 0) === 0) return ''
  if (key === 'inch') return ''
  if (key === 'weight') {
    return formatPositiveDecimal(row?.weight, { fixed: true })
  }
  return row?.[key] ?? ''
}

export const getStatusTone = (row, key, status) => {
  if (Object.hasOwn(workerColumnMeta, key)) {
    return getWorkerDisplayInfo(row, key)?.tone ?? String(status ?? '').trim()
  }
  return String(status ?? '').trim()
}

export const statusClass = (status) => {
  if (status === '출하완료') return 'bg-red-500 text-white'
  if (status === '작업완료') return 'bg-indigo-100 text-indigo-800'
  if (status === '작업중') return 'bg-teal-100 text-teal-800'
  if (status === '작업전') return 'bg-black/10 text-slate-700'
  if (status === '없음') return 'bg-white text-slate-700'
  if (status === '있음') return 'bg-slate-200 text-slate-700'
  if (/^\d{2}\.\d{2}$/.test(String(status ?? '').trim())) return 'bg-indigo-100 text-indigo-800'
  if (/^\d{2}\.\d{1,2}\.\d{1,2}$/.test(String(status ?? '').trim())) return 'bg-red-500 text-white'
  return 'bg-transparent text-slate-700'
}

export const getWorkerStatusClass = (row, columnKey) => {
  const tone = getStatusTone(row, columnKey, getCellText(row, columnKey))
  if (columnKey === 'worker_welding' && tone === '출하완료') return statusClass(tone)
  if (columnKey === 'worker_welding' && (tone === '작업중' || tone === '작업완료')) {
    return getWeldingInspectorClass(row?.welding_inspector, { includeBorder: false })
  }
  return statusClass(tone)
}

export const isStatusCompactColumn = (key) => ['worker_t', 'worker_nasa', 'worker_main', 'worker_welding'].includes(key)
export const isCompactTextColumn = (key) => ['drawing'].includes(key)

export const totalTableWidth = tableColumns.reduce((sum, column) => sum + column.width, 0)

export const getColumnStyle = (column) => ({
  width: `${(column.width / totalTableWidth) * 100}%`,
})

export const getBodyCellClass = (row, column) => {
  const classes = ['border', 'border-slate-200', 'h-[50px]', 'align-middle', 'text-[12px]', 'font-medium', 'text-slate-700']
  classes.push(column.align === 'center' ? 'text-center' : 'text-left')

  if (column.key === 'area' && String(row?.welding_schedule_date ?? '').trim()) {
    const inspector = String(row?.welding_schedule_inspector ?? '').trim()
    if (inspector === '민뚜라') {
      classes.push('bg-cyan-200', 'text-cyan-950')
    } else if (inspector === '진민택') {
      classes.push('bg-fuchsia-200', 'text-fuchsia-950')
    } else {
      classes.push('bg-purple-50', 'text-purple-950')
    }
  } else if (Boolean(row?.hold)) {
    classes.push('bg-orange-100')
  } else if (isStatusCompactColumn(column.key)) {
    if (Boolean(row?.shipment)) {
      classes.push(column.key === 'worker_welding' ? getWorkerStatusClass(row, column.key) : 'bg-red-500 text-white')
    } else if (Boolean(row?.outsourcing)) {
      classes.push('bg-slate-100')
    } else {
      classes.push(getWorkerStatusClass(row, column.key))
    }
  } else if (column.key === 'name' && Boolean(row?.calculation)) {
    classes.push('bg-lime-100')
  } else if (column.key === 'company' && Boolean(row?.drawing_date)) {
    classes.push('bg-slate-100')
  } else if (column.key === 'design_distributed' && Boolean(row?.ahn)) {
    classes.push('bg-blue-300')
  } else if (column.key === 'initial' && drawingQuantityMarks.get(Number(row?.id)) === 'failed') {
    classes.push('bg-red-300')
  } else if (column.key === 'initial' && drawingQuantityMarks.get(Number(row?.id)) === 'done') {
    classes.push('bg-yellow-200')
  } else if (column.key === 'head' && Boolean(row?.nasa_mark)) {
    classes.push('bg-orange-100', 'text-orange-900')
  } else if (column.key === 'drawing' && Boolean(row?.is_drawing)) {
    classes.push('bg-orange-100', 'text-orange-800')
  } else if (column.key === 'drawing') {
    classes.push('bg-white', 'text-black')
  } else if (['initial', 'design_distributed', 'delivery_due_date'].includes(column.key) && Boolean(row?.not_test)) {
    classes.push('bg-blue-100')
  } else if (Boolean(row?.outsourcing)) {
    classes.push('bg-[#FFF2C2]')
  }

  if (column.key === 'inch') {
    classes.push('relative', 'overflow-hidden', 'px-0.5', 'py-px')
  } else if (isStatusCompactColumn(column.key) || isCompactTextColumn(column.key)) {
    classes.push('px-1', 'py-px', 'font-semibold')
  } else {
    classes.push('px-2', 'py-px')
  }

  return classes
}
