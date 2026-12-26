CREATE TABLE "chat_cart_items" (
	"cart_id" text NOT NULL,
	"dish_id" text NOT NULL,
	"quantity" integer NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_cart_items_cart_id_dish_id_pk" PRIMARY KEY("cart_id","dish_id"),
	CONSTRAINT "chat_cart_items_quantity_check" CHECK ("chat_cart_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "chat_carts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"conversation_id" text,
	"version" integer DEFAULT 1 NOT NULL,
	"exclude_allergens" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "confirmations" ADD COLUMN "cart_id" text;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "cart_id" text;--> statement-breakpoint
ALTER TABLE "chat_cart_items" ADD CONSTRAINT "chat_cart_items_cart_id_chat_carts_id_fk" FOREIGN KEY ("cart_id") REFERENCES "public"."chat_carts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_cart_items" ADD CONSTRAINT "chat_cart_items_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "public"."dishes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_carts" ADD CONSTRAINT "chat_carts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_carts" ADD CONSTRAINT "chat_carts_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_carts_user_idx" ON "chat_carts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "chat_carts_conversation_idx" ON "chat_carts" USING btree ("conversation_id");--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_cart_id_chat_carts_id_fk" FOREIGN KEY ("cart_id") REFERENCES "public"."chat_carts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Everyone had one cart. It moves to their latest chat, or stays with their outside assistant if they never chatted here.
INSERT INTO "chat_carts" ("id", "user_id", "conversation_id", "version", "exclude_allergens", "updated_at")
SELECT coalesce(l."id", c."user_id"), c."user_id", l."id", c."version", c."exclude_allergens", c."updated_at"
FROM "carts" c LEFT JOIN LATERAL (SELECT v."id" FROM "conversations" v WHERE v."user_id" = c."user_id" ORDER BY v."last_active_at" DESC LIMIT 1) l ON true;--> statement-breakpoint
INSERT INTO "chat_cart_items" ("cart_id", "dish_id", "quantity", "added_at")
SELECT n."id", i."dish_id", i."quantity", i."added_at" FROM "cart_items" i JOIN "chat_carts" n ON n."user_id" = i."user_id";--> statement-breakpoint
UPDATE "confirmations" f SET "cart_id" = n."id" FROM "chat_carts" n WHERE n."user_id" = f."user_id";--> statement-breakpoint
UPDATE "groups" g SET "cart_id" = n."id" FROM "chat_carts" n WHERE n."user_id" = g."host_id";
