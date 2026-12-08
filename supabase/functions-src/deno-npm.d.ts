// Lets the app's TypeScript check read Deno's npm: imports.
declare module 'npm:@supabase/supabase-js@2' {
  export * from '@supabase/supabase-js';
}
