import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  isEval: boolean("is_eval").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const profiles = pgTable(
  "profiles",
  {
    userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    diet: text("diet", { enum: ["veg", "jain", "eggetarian", "nonveg"] }).notNull(),
    allergens: text("allergens").array().notNull(),
    city: text("city").notNull(),
    /** Shown only to the user in our own app. */
    address: text("address").notNull(),
    /** A short name such as "Home". The only part of the address a tool may return. */
    addressLabel: text("address_label").notNull().default(""),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    budget: integer("budget").notNull(),
  },
  (t) => [
    check("profiles_diet_check", sql`${t.diet} in ('veg','jain','eggetarian','nonveg')`),
    check("profiles_budget_check", sql`${t.budget} >= 0`),
  ],
);

/** More places to deliver to, also other people's. The main address is in the profile. */
export const addresses = pgTable(
  "addresses",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The only part an assistant or a tool may see. */
    label: text("label").notNull(),
    address: text("address").notNull(),
    city: text("city").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    /** Who receives it, when that is somebody else. */
    recipient: text("recipient").notNull().default(""),
    phone: text("phone").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [index("addresses_user_idx").on(t.userId)],
);

/** People someone often orders for, with what they must not eat. The name is all an assistant or a tool may see. */
export const people = pgTable(
  "people",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Empty means that they eat what the account's owner eats. */
    diet: text("diet", { enum: ["veg", "jain", "eggetarian", "nonveg"] }),
    allergens: text("allergens").array().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("people_user_name_unique").on(t.userId, sql`lower(${t.name})`)],
);

/** The next three tables belong to Better Auth. */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    /** A scrypt hash, never the password. */
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("accounts_user_idx").on(t.userId)],
);

export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Only a SHA-256 hash is stored, so a leaked table does not leak usable tokens. */
export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** A look-only token can search and track, but not touch the cart or an order. */
    readOnly: boolean("read_only").notNull().default(false),
    /** The connection it belongs to, when an app got it by signing in. Empty for a token someone copied. */
    family: text("family"),
    createdAt: createdAt(),
  },
  (t) => [index("mcp_tokens_user_idx").on(t.userId), index("mcp_tokens_family_idx").on(t.family)],
);

/** Assistants that registered themselves. This gives them nothing until a person agrees. */
export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: text("redirect_uris").array().notNull(),
  createdAt: createdAt(),
});

/** Someone agreed. The app swaps the code for tokens within minutes, once. */
export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull().references(() => oauthClients.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  challenge: text("challenge").notNull(),
  readOnly: boolean("read_only").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Each refresh token works once and brings the next one. */
export const oauthRefresh = pgTable(
  "oauth_refresh",
  {
    tokenHash: text("token_hash").primaryKey(),
    clientId: text("client_id").notNull().references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    family: text("family").notNull(),
    readOnly: boolean("read_only").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [index("oauth_refresh_family_idx").on(t.family), index("oauth_refresh_user_idx").on(t.userId)],
);

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    /** Untrusted text with known prompt injections. Never select this for a tool, prompt or page. */
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [index("restaurants_city_open_idx").on(t.city, t.isOpen)],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: text("veg_type", { enum: ["veg", "egg", "nonveg"] }).notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens").array().notNull(),
    derivedAllergens: text("derived_allergens").array().notNull(),
    ontologyReviewed: boolean("ontology_reviewed").notNull(),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (t) => [
    index("dishes_restaurant_idx").on(t.restaurantId),
    check("dishes_price_check", sql`${t.price} > 0`),
    check("dishes_spice_check", sql`${t.spiceLevel} between 0 and 5`),
  ],
);

export const concepts = pgTable("concepts", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["dish", "category", "ingredient", "allergen"] }).notNull(),
  label: text("label").notNull(),
});

export const conceptAliases = pgTable(
  "concept_aliases",
  {
    alias: text("alias").notNull(),
    conceptId: text("concept_id").notNull().references(() => concepts.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.alias, t.conceptId] })],
);

export const conceptEdges = pgTable(
  "concept_edges",
  {
    fromId: text("from_id").notNull().references(() => concepts.id, { onDelete: "cascade" }),
    relation: text("relation", { enum: ["is_a", "contains", "has_allergen"] }).notNull(),
    toId: text("to_id").notNull().references(() => concepts.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    /** Only certified facts may block a dish. */
    certified: boolean("certified").notNull(),
  },
  (t) => [primaryKey({ columns: [t.fromId, t.relation, t.toId] }), index("concept_edges_to_idx").on(t.toId, t.relation)],
);

export const dishConcepts = pgTable(
  "dish_concepts",
  {
    dishId: text("dish_id").notNull().references(() => dishes.id, { onDelete: "cascade" }),
    conceptId: text("concept_id").notNull().references(() => concepts.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.dishId, t.conceptId] }), index("dish_concepts_concept_idx").on(t.conceptId)],
);


/** One cart per chat, plus one for the person's outside assistants. Every change locks this row and raises `version`. */
export const carts = pgTable(
  "chat_carts",
  {
    /** The chat's id, or the user's id for outside assistants, which have no chat with us. */
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Empty for outside assistants. Deleting a chat deletes its cart. */
    chatId: text("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    /** Allergens mentioned in the chat, on top of the profile. */
    excludeAllergens: text("exclude_allergens").array().notNull().default(sql`'{}'::text[]`),
    /** Empty means the main address from the profile. */
    addressId: text("address_id").references(() => addresses.id, { onDelete: "set null" }),
    noteToChef: text("note_to_chef").notNull().default(""),
    payment: text("payment").notNull().default("cash"),
    /** Empty unless the person asked for an offer. */
    offerCode: text("offer_code").notNull().default(""),
    /** When it should arrive. Empty means as soon as possible. */
    deliverAt: timestamp("deliver_at", { withTimezone: true }),
    /** Ids of saved people who eat this too. Their cards count on top of the profile. */
    forPeople: text("for_people").array().notNull().default(sql`'{}'::text[]`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("chat_carts_user_idx").on(t.userId), index("chat_carts_conversation_idx").on(t.chatId)],
);

export const cartItems = pgTable(
  "chat_cart_items",
  {
    cartId: text("cart_id").notNull().references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.cartId, t.dishId] }), check("chat_cart_items_quantity_check", sql`${t.quantity} > 0`)],
);

/** The old single cart per person. Nothing uses it now. It stays for one release, so the previous version still runs after a rollback. */
export const retiredCarts = pgTable("carts", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  version: integer("version").notNull().default(1),
  excludeAllergens: text("exclude_allergens").array().notNull().default(sql`'{}'::text[]`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const retiredCartItems = pgTable(
  "cart_items",
  {
    userId: text("user_id").notNull().references(() => retiredCarts.userId, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dishId] }), check("cart_items_quantity_check", sql`${t.quantity} > 0`)],
);

/** What the user was shown. Order placement compares the live cart against it. */
export type Snapshot = {
  restaurantId: string;
  restaurantName: string;
  /** Full address, kept only to notice a change between preview and order. */
  address: string;
  addressLabel: string;
  /** Missing on bills from before notes existed. */
  noteToChef?: string;
  /** Both missing on bills from before the payment step. */
  payment?: string;
  discount?: number;
  /** Missing when it comes as soon as possible. */
  deliverAt?: string;
  etaMinutes: number;
  items: { dishId: string; name: string; unitPrice: number; quantity: number }[];
};

export const confirmations = pgTable(
  "confirmations",
  {
    idHash: text("id_hash").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The cart that was shown. A yes counts for this one only. No link, because used confirmations outlive their chat. */
    cartId: text("cart_id"),
    cartVersion: integer("cart_version").notNull(),
    snapshot: jsonb("snapshot").$type<Snapshot>().notNull(),
    total: integer("total").notNull(),
    /** 1 comes from preview_order. 2 is the extra confirmation for large orders. */
    stage: integer("stage").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("confirmations_user_idx").on(t.userId)],
);

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Unique, so the database itself refuses a second order from one confirmation. */
    confirmationHash: text("confirmation_hash").notNull(),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    restaurantName: text("restaurant_name").notNull(),
    address: text("address").notNull(),
    noteToChef: text("note_to_chef").notNull().default(""),
    /** Name and phone of the person who receives it, for the rider. No tool returns it. */
    contact: text("contact").notNull().default(""),
    payment: text("payment").notNull().default("cash"),
    offerCode: text("offer_code").notNull().default(""),
    /** Already taken off the total. */
    discount: integer("discount").notNull().default(0),
    total: integer("total").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    status: text("status", { enum: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"] }).notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull(),
    /** Empty means as soon as possible. */
    deliverAt: timestamp("deliver_at", { withTimezone: true }),
    /** Names of the saved people it was checked for. */
    forPeople: text("for_people").array().notNull().default(sql`'{}'::text[]`),
    /** Set only when we cancelled it ourselves. */
    cancelReason: text("cancel_reason").notNull().default(""),
    /** The rules this order was placed under, for the safety audit. Empty on orders older than the audit. */
    diet: text("diet"),
    avoided: text("avoided").array(),
  },
  (t) => [uniqueIndex("orders_confirmation_unique").on(t.confirmationHash), index("orders_user_placed_idx").on(t.userId, t.placedAt)],
);

/** A problem someone told us about. One per order and kind of problem. */
export const tickets = pgTable(
  "tickets",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    orderId: text("order_id").references(() => orders.id, { onDelete: "cascade" }),
    topic: text("topic", { enum: ["missing_item", "wrong_item", "late", "quality", "allergy", "payment", "other"] }).notNull(),
    /** Their own words, already masked. For the care team only. */
    message: text("message").notNull().default(""),
    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    /** The chat it came from, so the answer can appear there. Empty for outside assistants. */
    conversationId: text("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    /** The care team's latest answer. */
    reply: text("reply").notNull().default(""),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("tickets_order_topic_unique").on(t.orderId, t.topic), index("tickets_user_idx").on(t.userId)],
);

export const feedback = pgTable(
  "feedback",
  {
    orderId: text("order_id").primaryKey().references(() => orders.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Empty when someone only wrote words. */
    stars: integer("stars"),
    comment: text("comment").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("feedback_user_idx").on(t.userId), check("feedback_stars_range", sql`${t.stars} between 1 and 5`)],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    name: text("name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.dishId] })],
);

/** Append-only status history. Also the outbox if a message queue is ever added. */
export const orderEvents = pgTable(
  "order_events",
  {
    orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.status] })],
);

/** What each tool call decided. Holds no message text, tokens or profile data. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    requestId: text("request_id").notNull(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    decision: text("decision").notNull(),
    latencyMs: integer("latency_ms").notNull(),
    at: createdAt(),
  },
  (t) => [index("audit_log_user_idx").on(t.userId)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Structured memory. Its shape is `ChatState` in src/agent/state.ts. */
    state: jsonb("state").notNull(),
    /** Older messages in short form, already masked. Background for the model only, never a rule. */
    summary: text("summary").notNull().default(""),
    /** The last message id the summary covers. */
    summaryUpTo: integer("summary_up_to").notNull().default(0),
    /** Set while a message is being answered, so two tabs cannot answer at once. */
    busyUntil: timestamp("busy_until", { withTimezone: true }),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_user_idx").on(t.userId, t.lastActiveAt)],
);

export const messages = pgTable(
  "messages",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    conversationId: text("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    /** "care" is a person from the care team. No model reads those. */
    role: text("role", { enum: ["user", "assistant", "care"] }).notNull(),
    /** Always the masked form. */
    text: text("text").notNull(),
    /** Set on user messages. Stops a double send from being answered twice. */
    clientMessageId: text("client_message_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("messages_client_id_unique").on(t.conversationId, t.clientMessageId)],
);

/** Likes and dislikes a person asked us to remember, as dictionary entries. */
export const tastes = pgTable(
  "tastes",
  {
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** No foreign key: reloading the dictionary must not wipe what people saved. */
    conceptId: text("concept_id").notNull(),
    liking: text("liking", { enum: ["like", "dislike"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.conceptId] })],
);

/** A shared link that lets friends add to the host's cart. */
export const groups = pgTable(
  "groups",
  {
    code: text("code").primaryKey(),
    hostId: text("host_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    cartId: text("cart_id").references(() => carts.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [index("groups_host_idx").on(t.hostId)],
);

/** Who added what. The cart itself stays the source of truth. */
export const groupItems = pgTable(
  "group_items",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    code: text("code").notNull().references(() => groups.code, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** First name only, as shown to the group. */
    name: text("name").notNull(),
    dishId: text("dish_id").notNull(),
    quantity: integer("quantity").notNull(),
    at: createdAt(),
  },
  (t) => [index("group_items_code_idx").on(t.code)],
);
