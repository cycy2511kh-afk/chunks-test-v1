-- Test System v2 Updates (R5 & R6):
-- 1. Track selected TTS model & voice on test_audio_assets.
-- 2. Store bilingual chosen words (chosen_word_en, chosen_word_vi) on test_items.
-- 3. Add prompt_language to test_run_sync_state and recreate get_red_secondary_screen_state RPC safely.

-- ---------------------------------------------------------------------------
-- 1. Audio Asset Metadata (Model & Voice)
-- ---------------------------------------------------------------------------

alter table public.test_audio_assets
  add column if not exists tts_model text,
  add column if not exists tts_voice text;

-- ---------------------------------------------------------------------------
-- 2. Test Items Chosen Words (24Q Workbook Alignment)
-- ---------------------------------------------------------------------------

alter table public.test_items
  add column if not exists chosen_word_en text,
  add column if not exists chosen_word_vi text;

-- ---------------------------------------------------------------------------
-- 3. Red Secondary Screen Single-Language Sync
-- ---------------------------------------------------------------------------

alter table public.test_run_sync_state
  add column if not exists prompt_language text not null default 'en'
  check (prompt_language in ('en', 'vi'));

-- Must DROP before recreating because return column signature changes (avoids SQLSTATE 42P13)
drop function if exists public.get_red_secondary_screen_state(uuid, text);

create function public.get_red_secondary_screen_state(
  p_run_id uuid,
  p_share_token text
)
returns table (
  run_id uuid,
  level integer,
  mode integer,
  current_item_index integer,
  hint_count integer,
  active_hints_json jsonb,
  status text,
  updated_at timestamptz,
  prompt_language text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_run_id is null or char_length(coalesce(p_share_token, '')) < 16 then
    return;
  end if;

  return query
  select
    s.run_id,
    s.level,
    s.mode,
    s.current_item_index,
    s.hint_count,
    s.active_hints_json,
    s.status,
    s.updated_at,
    s.prompt_language
  from public.test_run_sync_state s
  where s.run_id = p_run_id
    and s.share_token = p_share_token;
end;
$$;

revoke all on function public.get_red_secondary_screen_state(uuid, text) from public;
grant execute on function public.get_red_secondary_screen_state(uuid, text) to anon, authenticated;
