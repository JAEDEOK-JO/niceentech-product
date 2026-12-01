import { supabase } from '@/lib/supabase'

const PAGE_SIZE = 1000
const COLUMNS = 'id,product_list_id,test_date,company,place,area,initial,field,field_label,old_value,new_value,changed_by_name,changed_at'

export const fetchClickHistory = async (testDate) => {
  const date = String(testDate ?? '').trim()
  if (!date) return { ok: true, rows: [] }

  const rows = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('product_list_click_history')
      .select(COLUMNS)
      .eq('test_date', date)
      .order('changed_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1)

    if (error) return { ok: false, rows: [] }
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE_SIZE) break
  }
  return { ok: true, rows }
}

const pad = (value) => String(value).padStart(2, '0')

export const formatHistoryTime = (value) => {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getFullYear()).slice(2)}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const OFF = 'border-slate-200 bg-slate-100 text-slate-500'

const STATUS_TONES = {
  작업중: 'border-sky-200 bg-sky-100 text-sky-800',
  작업완료: 'border-emerald-200 bg-emerald-100 text-emerald-800',
  출하완료: 'border-violet-200 bg-violet-100 text-violet-800',
}

const TOGGLE_FIELDS = {
  shipment: { on: { text: '출하', tone: 'border-violet-200 bg-violet-100 text-violet-800' }, off: '출하 전' },
  ahn: { on: { text: '확인', tone: 'border-blue-300 bg-blue-200 text-blue-900' }, off: '미확인' },
  drawing_date: { on: { text: '배포', tone: 'border-indigo-200 bg-indigo-100 text-indigo-800' }, off: '미배포' },
  stamp: { on: { text: '증지', tone: 'border-yellow-300 bg-yellow-200 text-yellow-900' }, off: '없음' },
  nasa_mark: { on: { text: '표시', tone: 'border-orange-200 bg-orange-100 text-orange-800' }, off: '없음' },
}

const isOn = (field, value) => {
  if (field === 'drawing_date') return Boolean(String(value ?? '').trim())
  return value === 'true'
}

export const historyValueBadge = (field, value) => {
  const toggle = TOGGLE_FIELDS[field]
  if (toggle) {
    return isOn(field, value) ? toggle.on : { text: toggle.off, tone: OFF }
  }
  const text = String(value ?? '').trim()
  if (!text || text === '없음' || text === '작업전') return { text: '없음', tone: OFF }
  return { text, tone: STATUS_TONES[text] ?? OFF }
}

const FIELD_TONES = {
  worker_t: 'bg-sky-600',
  worker_nasa: 'bg-orange-500',
  worker_main: 'bg-teal-600',
  worker_welding: 'bg-rose-600',
  shipment: 'bg-violet-600',
  ahn: 'bg-blue-600',
  drawing_date: 'bg-indigo-600',
  stamp: 'bg-yellow-500',
  nasa_mark: 'bg-amber-600',
}

export const historyFieldTone = (field) => FIELD_TONES[field] ?? 'bg-slate-600'
