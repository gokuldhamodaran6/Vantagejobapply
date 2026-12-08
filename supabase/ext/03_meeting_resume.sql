-- Meeting copilot, interview mode: the extension's server reads the person's main resume to answer questions about
-- them during a call (tell me about yourself, walk me through your background...). Read-only; called by the server
-- with the ingest secret after the extension key has been checked, never by the browser.
create or replace function public.ext_resume(secret text, p_user uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'private'
as $$
begin
  perform private.check_secret(secret);
  return (select jsonb_build_object('content', r.content, 'updated_at', r.updated_at)
            from public.resumes r
           where r.user_id = p_user and coalesce(r.kind, '') <> 'tailored' and jsonb_array_length(coalesce(r.content->'experience', '[]'::jsonb)) > 0
           order by r.is_master desc, r.updated_at desc nulls last
           limit 1);
end $$;
revoke all on function public.ext_resume(text, uuid) from public;
grant execute on function public.ext_resume(text, uuid) to anon, authenticated, service_role;
