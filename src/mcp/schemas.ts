import { z } from "zod";
import { PAYMENTS } from "@/core/checkout";
import { MAX_QUANTITY, ORDER_STATUSES } from "@/core/constants";

/** Tool inputs and outputs. These are the public contract, so change them with care. */

const dishId = z.string().min(1).max(20).describe('Dish id, for example "D0001"');
const allergens = z.array(z.string().max(40)).max(20);
const problem = z.object({ code: z.string(), message: z.string() });
const place = z.object({ id: z.string(), name: z.string() });
const line = z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number(), line_total: z.number() });
const vegType = z.enum(["veg", "egg", "nonveg"]);

const dish = z.object({
  id: z.string(), name: z.string(), price: z.number().describe("Rupees"), veg_type: vegType, jain_friendly: z.boolean(),
  spice_level: z.number().describe("0 (none) to 5 (hottest)"), allergens: z.array(z.string()), rating: z.number(), eta_minutes: z.number(),
});

export const inputs = {
  search_restaurants: z.object({
    query: z.string().max(200).optional().describe('Dish, ingredient or restaurant words, for example "paneer biryani"'),
    cuisine: z.string().max(60).optional().describe("South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Desserts or Seafood"),
    veg_only: z.boolean().optional(),
    max_price: z.number().min(0).max(100_000).optional().describe("Highest price for one dish, in rupees"),
    min_rating: z.number().min(0).max(5).optional().describe("Lowest dish rating"),
    max_eta_minutes: z.number().min(0).max(600).optional().describe("Longest delivery time, cooking and travel together"),
    min_spice: z.number().min(0).max(5).optional().describe('3 or more suits "spicy"'),
    max_spice: z.number().min(0).max(5).optional().describe('2 or less suits "mild"'),
    exclude_allergens: allergens.optional().describe("Allergens the user mentioned. Their saved allergens always apply."),
  }),
  get_menu: z.object({ restaurant_id: z.string().min(1).max(20).describe('Restaurant id, for example "R001"') }),
  add_to_cart: z.object({
    dish_id: dishId,
    quantity: z.number().int().min(0).max(MAX_QUANTITY).optional().describe("Default 1. With mode set, 0 removes the dish."),
    mode: z.enum(["add", "set"]).optional().describe('add (default) increases the quantity. set makes it exact, as in "make it two".'),
    replaces_dish_id: dishId.optional().describe("Swap: removes this dish and keeps its quantity unless one is given"),
    replace_cart: z.boolean().optional().describe("Empties the cart first. Only after the user agrees."),
    exclude_allergens: allergens.optional().describe("Allergens the user mentioned. Kept on this cart until it is ordered."),
  }),
  view_cart: z.object({}),
  preview_order: z.object({
    max_total: z.number().positive().max(1_000_000).optional().describe("The user's limit for the whole order, in rupees"),
    deliver_to: z.string().min(1).max(40).optional().describe('Name of a saved address, for example "Office". Leave out to keep the current one.'),
    note_to_chef: z.string().max(140).optional().describe("The user's own words for the kitchen. Kept on this cart until it is ordered. An empty text removes it. Allergies belong in exclude_allergens."),
    payment: z.enum(PAYMENTS).optional().describe("cash on delivery (default), or upi_demo. This is a demo, so no money ever moves."),
    offer_code: z.string().max(20).optional().describe("An offer from view_cart, only if the user asks for one. An empty text removes it."),
  }),
  place_order: z.object({ confirmation_id: z.string().min(1).max(100).describe("From preview_order, after the user said yes") }),
  track_order: z.object({ order_id: z.string().min(1).max(40).optional().describe("Leave out for the latest order") }),
  cancel_order: z.object({ order_id: z.string().min(1).max(40) }),
};

const cart = z.object({
  empty: z.boolean(), restaurant: place.nullable(),
  items: z.array(line.extend({ spice_level: z.number(), blocked_reasons: z.array(problem) })),
  total: z.number(), eta_minutes: z.number().nullable(), exclude_allergens: z.array(z.string()), deliver_to: z.string(), note_to_chef: z.string(), over_budget: z.boolean(), can_preview: z.boolean(),
});

const price = { offer_code: z.string(), discount: z.number().describe("Already taken off the total"), payment: z.enum(PAYMENTS) };
const status = z.enum(ORDER_STATUSES);
const order = z.object({
  order_id: z.string(), status, restaurant: place, items: z.array(line), total: z.number(), ...price, address: z.string(), note_to_chef: z.string(), eta_minutes: z.number(),
  placed_at: z.string(), history: z.array(z.object({ status, at: z.string() })), can_cancel: z.boolean(), simulated: z.literal(true),
});

export const outputs = {
  search_restaurants: z.object({
    city: z.string(),
    exact_match: z.boolean().describe("False when these are near misses"),
    relaxed: z.array(z.string()).describe("Limits these results do not meet. Tell the user."),
    could_not_check: z.array(z.string()).describe("Things we have no data on. Tell the user."),
    restaurants: z.array(place.extend({ cuisine: z.string(), rating: z.number(), open_hours: z.string(), dishes: z.array(dish.extend({ taste: z.enum(["liked", "disliked"]).optional().describe("From tastes the user saved") })) })),
  }),
  get_menu: z.object({
    restaurant: place.extend({ city: z.string(), cuisine: z.string(), rating: z.number(), open_hours: z.string(), is_open: z.boolean() }),
    dishes: z.array(dish.extend({ orderable: z.boolean(), blocked_reasons: z.array(problem) })),
  }),
  add_to_cart: cart,
  view_cart: cart.extend({
    saved_addresses: z.array(z.string()).describe("Names for deliver_to in preview_order"),
    offers: z.array(z.object({ code: z.string(), detail: z.string(), usable: z.boolean() })).describe("Demo offers for offer_code in preview_order. Mention them only if the user asks."),
  }),
  preview_order: z.object({
    confirmation_id: z.string(), expires_at: z.string(), restaurant: place, items: z.array(line), subtotal: z.number(), total: z.number(), ...price, address: z.string(), note_to_chef: z.string(),
    eta_minutes: z.number(), safety_check: z.object({ diet: z.string(), allergens_avoided: z.array(z.string()), passed: z.literal(true) }),
    warnings: z.array(z.string()), requires_second_confirmation: z.boolean(), next_step: z.string(),
  }),
  place_order: order,
  track_order: order.extend({
    recent_orders: z.array(z.object({ order_id: z.string(), restaurant: z.string(), items: z.array(z.string()), total: z.number(), placed_at: z.string() })).describe("Up to 5 earlier orders that were not cancelled, newest first"),
  }),
  cancel_order: order,
};

export type ToolName = keyof typeof inputs;
