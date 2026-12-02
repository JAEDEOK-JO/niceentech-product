import { supabase } from '@/lib/supabase'

export async function fetchQuantityRules() {
  const { data, error } = await supabase
    .from('drawing_quantity_rules')
    .select('id, rule, source, created_by_name, created_at')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data ?? []
}


export async function deleteQuantityRule(id) {
  const { error } = await supabase.from('drawing_quantity_rules').delete().eq('id', id)
  if (error) throw error
}
