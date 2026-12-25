ALTER TABLE "variants" ADD COLUMN "rate" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "old" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "variants" SET "rate" = l."rate" FROM (SELECT DISTINCT ON (x."variant_id") x."variant_id", x."rate" FROM "purchase_lines" x JOIN "purchases" p ON p."id" = x."purchase_id" WHERE NOT p."cancelled" ORDER BY x."variant_id", x."id" DESC) l WHERE l."variant_id" = "variants"."id";
