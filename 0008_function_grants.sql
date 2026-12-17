-- Fix: 0006 revoked the staff functions from PUBLIC, which also removed signed-in users' access on projects that have
-- no separate default grant for the "authenticated" role. Without it, mod_queue fails for every moderator, and the
-- policies that call is_moderator() (audit log, status-media reads) can fail for everyone.
-- Safe to grant: each mod_* function checks the caller's staff role and verified second factor inside.
-- Idempotent, so it is also safe on projects where the grants already exist.

grant execute on function
  public.is_moderator(),
  public.mod_role(),
  public.mod_queue(text, integer, integer),
  public.mod_report_detail(uuid),
  public.mod_dismiss(uuid, text),
  public.mod_warn(uuid, text, uuid),
  public.mod_suspend(uuid, integer, text, uuid),
  public.mod_unsuspend(uuid, text),
  public.mod_remove_content(uuid, text)
to authenticated;

-- Also made explicit, because row-level-security policies and the app call these as the signed-in user.
grant execute on function
  public.is_member(uuid),
  public.can_message(uuid),
  public.start_direct_chat(uuid)
to authenticated;
