// lib/supabase-admin.ts
import { createClient } from '@supabase/supabase-js'

// Bypasses row level security: server only, never give it a NEXT_PUBLIC_ name.
// The old name is a temporary fallback until SUPABASE_ADMIN is set everywhere.
const adminKey = process.env.SUPABASE_ADMIN || process.env.NEXT_PUBLIC_SUPABASE_ADMIN

if (!process.env.NEXT_PUBLIC_SUPABASE_URL) throw new Error('NEXT_PUBLIC_SUPABASE_URL is not set')
if (!adminKey) throw new Error('SUPABASE_ADMIN is not set')
if (!process.env.SUPABASE_ADMIN) console.warn('SUPABASE_ADMIN is not set, using NEXT_PUBLIC_SUPABASE_ADMIN')

export const supabaseAdmin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, adminKey)
