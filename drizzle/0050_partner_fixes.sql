-- Ananta Partner Network fixes before live testing (5 Dec 2026).
--
-- 1. Flags: a staff flag, an unusual adjustment and a possible duplicate payout are told apart by their text, so a
--    second one for the same partner is recorded instead of failing (manual) or being missed (system detectors).
DROP INDEX IF EXISTS partner_flags_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS partner_flags_uidx ON partner_flags (kind, COALESCE(partner_id, 0), COALESCE(voucher_no, ''), COALESCE(referral_id, 0),
  (CASE WHEN kind IN ('manual', 'unusual_adjustment', 'duplicate_payout') THEN md5(detail) ELSE '' END));
--> statement-breakpoint

-- 2. A settled month is worked out again only once every bill of that month is validated or rejected, so a bill
--    nobody has validated never reaches a statement through a recalculation adjustment.
CREATE OR REPLACE FUNCTION partner_detect_adjustments() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE r record; fresh jsonb; diff numeric; n integer := 0; sid integer;
BEGIN
  FOR r IN SELECT m.* FROM partner_months m WHERE m.settled_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM partner_commissions pc JOIN partner_referrals rr ON rr.id = pc.referral_id
                    WHERE pc.partner_id = m.partner_id AND partner_month_of(pc.billed_at) = m.month AND pc.status = 'pending' AND NOT pc.excluded
                      AND rr.verify_status IS DISTINCT FROM 'pending')
  LOOP
    fresh := partner_month_calc(r.partner_id, r.month);
    diff := (fresh ->> 'standard')::numeric + (fresh ->> 'campaign')::numeric + (fresh ->> 'bonus')::numeric
      - (COALESCE(r.standard_commission, r.commission) + COALESCE(r.campaign_commission, 0) + r.bonus)
      - COALESCE((SELECT sum(amount) FROM partner_adjustments a WHERE a.partner_id = r.partner_id AND a.month = r.month AND a.kind = 'recalc'), 0);
    IF abs(diff) >= 0.01 THEN
      SELECT id INTO sid FROM partner_settlements WHERE partner_id = r.partner_id AND month = r.month;
      INSERT INTO partner_adjustments (partner_id, kind, month, amount, reason, original_settlement_id, rule_version_id)
      VALUES (r.partner_id, 'recalc', r.month, round(diff, 2),
        'Recalculated after settlement: eligible sales ₹' || to_char(r.eligible_sales, 'FM99,99,99,990.00') || ' → ₹' || to_char((fresh ->> 'eligible')::numeric, 'FM99,99,99,990.00')
          || ', level ' || r.commission_level || ' → ' || (fresh ->> 'level'), sid, r.rule_version_id);
      UPDATE partner_settlements SET status = CASE WHEN status = 'paid' THEN 'adjusted' ELSE status END,
        adjusted_at = now(), updated_at = now() WHERE id = sid;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END
$$;
