-- Only the server grants platform admins (owner connection); the app can only check.
REVOKE INSERT, UPDATE, DELETE ON "platform_admins" FROM app_user;--> statement-breakpoint
-- Every tenant with its subscription, for the platform admin's list. SECURITY
-- DEFINER reads past RLS, so it answers only inside a transaction where the app
-- set `app.platform_admin` to a user that is a platform admin.
CREATE FUNCTION "public"."platform_tenants"()
RETURNS TABLE (
  id text,
  name text,
  created_at timestamptz,
  members bigint,
  owner_email text,
  plan plan_key,
  cycle billing_cycle,
  trial_ends_on date,
  paid_through date,
  cancel_at_period_end boolean,
  suspended_at timestamptz,
  suspend_reason text,
  support_access_until timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT o.id, o.name, o.created_at,
    (SELECT count(*) FROM member m WHERE m.organization_id = o.id),
    (SELECT u.email FROM member m JOIN "user" u ON u.id = m.user_id
      WHERE m.organization_id = o.id AND m.role LIKE '%owner%'
      ORDER BY m.created_at LIMIT 1),
    s.plan, s.cycle, s.trial_ends_on, s.paid_through, s.cancel_at_period_end,
    s.suspended_at, s.suspend_reason, s.support_access_until
  FROM organization o
  LEFT JOIN subscriptions s ON s.tenant_id = o.id
  WHERE EXISTS (
    SELECT 1 FROM platform_admins a
    WHERE a.user_id = nullif(current_setting('app.platform_admin', true), '')
  )
  ORDER BY o.created_at DESC
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."platform_tenants"() FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."platform_tenants"() TO app_user;
