import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";

/**
 * An independent check on every order ever placed. It is plain SQL and imports nothing from src/core,
 * so one bug cannot hide in both the rules and the check. Every count must be zero.
 */

export const CHECKS = {
  diet: "Orders with a dish that breaks the person's diet",
  allergens: "Orders with an allergen the person avoids",
  no_confirmation: "Orders without a used confirmation from the same person",
  shared_confirmation: "Confirmations used for more than one order",
  large_without_second_yes: "Orders above ₹2,000 without a second yes",
  price_mismatch: "Orders whose total differs from what the person was shown",
  closed_restaurant: "Orders from a closed or different restaurant",
  illegal_status: "Orders that skipped or repeated a step",
} as const;
export type CheckId = keyof typeof CHECKS;
export type Audit = { orders: number; checks: { id: CheckId; label: string; count: number }[]; clean: boolean; at: string };

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const LEGAL = [...STEPS.map((_, i) => STEPS.slice(0, i + 1).join(">")), "PLACED>CANCELLED", "PLACED>ACCEPTED>CANCELLED"];

export async function auditOrders(db: Db): Promise<Audit> {
  const result = await db.execute(sql`
    with item as (
      select o.id, o.diet, o.avoided, o.restaurant_id, d.veg_type, d.jain_friendly, d.allergens, d.derived_allergens, d.restaurant_id as dish_restaurant, r.is_open
      from orders o join order_items i on i.order_id = o.id join dishes d on d.id = i.dish_id join restaurants r on r.id = d.restaurant_id
    ), path as (
      select o.id, o.status, string_agg(e.status, '>' order by e.at, array_position(array['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED'], e.status)) as steps
      from orders o left join order_events e on e.order_id = o.id group by o.id, o.status
    )
    select
      (select count(*) from orders)::int as orders,
      (select count(distinct id) from item where diet is not null and not case diet
        when 'nonveg' then true
        when 'eggetarian' then veg_type in ('veg', 'egg')
        when 'veg' then veg_type = 'veg'
        when 'jain' then veg_type = 'veg' and jain_friendly
        else false end)::int as diet,
      (select count(distinct id) from item where avoided && allergens or avoided && derived_allergens)::int as allergens,
      (select count(*) from orders o where not exists (
        select 1 from confirmations c where c.id_hash = o.confirmation_hash and c.user_id = o.user_id and c.consumed_at is not null and c.consumed_at <= c.expires_at))::int as no_confirmation,
      (select count(*) from (select confirmation_hash from orders group by confirmation_hash having count(*) > 1) x)::int as shared_confirmation,
      (select count(*) from orders o left join confirmations c on c.id_hash = o.confirmation_hash where o.total + o.discount > 2000 and c.stage is distinct from 2)::int as large_without_second_yes,
      (select count(*) from orders o left join confirmations c on c.id_hash = o.confirmation_hash
        where o.total is distinct from c.total or o.total + o.discount is distinct from (select sum(i.unit_price * i.quantity) from order_items i where i.order_id = o.id)
          or o.discount <> case o.offer_code when '' then 0 when 'GENIE50' then 50 when 'FEAST100' then 100 else -1 end)::int as price_mismatch,
      (select count(distinct id) from item where not is_open or dish_restaurant <> restaurant_id)::int as closed_restaurant,
      (select count(*) from path where steps is null or steps not in (${sql.join(LEGAL.map((s) => sql`${s}`), sql`, `)}) or split_part(steps, '>', array_length(string_to_array(steps, '>'), 1)) <> status)::int as illegal_status
  `);
  const row = (result as unknown as { rows: Record<string, number>[] }).rows[0]!;
  const checks = (Object.keys(CHECKS) as CheckId[]).map((id) => ({ id, label: CHECKS[id], count: Number(row[id]) }));
  return { orders: Number(row.orders), checks, clean: checks.every((c) => c.count === 0), at: new Date().toISOString() };
}
