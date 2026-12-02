import type { SupabaseClient } from 'npm:@supabase/supabase-js'

export async function isWebhook(supabase: SupabaseClient, req: Request) {
  const header = String(req.headers.get('x-drawing-quality-secret') ?? '')
  if (!header) return false

  const { data, error } = await supabase
    .from('system_push_config')
    .select('value')
    .eq('key', 'drawing_quality_webhook_secret')
    .maybeSingle()

  if (error || !data?.value) return false
  return data.value === header
}

export async function isActiveMember(supabase: SupabaseClient, req: Request) {
  const token = String(req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return false
  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data.user) return false

  const { data: profile } = await supabase
    .from('profiles')
    .select('activate, role')
    .eq('id', data.user.id)
    .maybeSingle()
  // spmt, spmt_admin 은 SPMT 전용 계정이라 나이스엔테크 기능을 쓰지 못한다.
  const spmtOnly = ['spmt', 'spmt_admin'].includes(String(profile?.role ?? ''))
  return profile?.activate === true && !spmtOnly
}

export async function requestUser(supabase: SupabaseClient, req: Request) {
  const token = String(req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const { data } = await supabase.auth.getUser(token)
  if (!data.user) return null
  const { data: profile } = await supabase.from('profiles').select('name').eq('id', data.user.id).maybeSingle()
  return { id: data.user.id, name: String(profile?.name ?? '').trim() || null }
}
