import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

const url = import.meta.env.VITE_SUPABASE_URL;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;

// False until .env.local is filled in, so the UI still runs on demo data in development.
export const HAS_BACKEND = Boolean(url && anon);

// A production build without keys would quietly show demo data to real users. Stop instead.
if (import.meta.env.PROD && !HAS_BACKEND) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Set them in your host before building.');
}

// Anon key only. The service-role key must never ship to the browser.
// Typed with the database schema, so table names, columns and insert shapes are checked at build time.
export const supabase = createClient<Database>(url ?? 'http://localhost:54321', anon ?? 'anon-key-missing');
