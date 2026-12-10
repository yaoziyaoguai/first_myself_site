import {
  type MigrateDownArgs,
  type MigrateUpArgs,
  sql,
} from "@payloadcms/db-postgres";
import {
  BLOG_SERIES_COLUMNS_ASSERT_SQL,
  BLOG_SERIES_FOREIGN_KEYS_ASSERT_SQL,
  BLOG_SERIES_INDEXES_ASSERT_SQL,
} from "../migrationContracts";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    DO $blog_series_enums$
    DECLARE
      actual_labels text[];
    BEGIN
      IF NOT EXISTS (
        SELECT 1
          FROM pg_type t
          JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = 'public'
           AND t.typname = 'enum_blog_series_progress'
      ) THEN
        CREATE TYPE "public"."enum_blog_series_progress" AS ENUM(
          'ongoing', 'completed'
        );
      ELSE
        SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
          INTO actual_labels
          FROM pg_enum e
          JOIN pg_type t ON t.oid = e.enumtypid
          JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = 'public'
           AND t.typname = 'enum_blog_series_progress';
        IF actual_labels IS DISTINCT FROM ARRAY['ongoing', 'completed'] THEN
          RAISE EXCEPTION 'Incompatible enum public.enum_blog_series_progress: expected [ongoing, completed], got %', actual_labels;
        END IF;
      END IF;

      IF NOT EXISTS (
        SELECT 1
          FROM pg_type t
          JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = 'public'
           AND t.typname = 'enum_blog_series_status'
      ) THEN
        CREATE TYPE "public"."enum_blog_series_status" AS ENUM(
          'draft', 'published'
        );
      ELSE
        SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
          INTO actual_labels
          FROM pg_enum e
          JOIN pg_type t ON t.oid = e.enumtypid
          JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = 'public'
           AND t.typname = 'enum_blog_series_status';
        IF actual_labels IS DISTINCT FROM ARRAY['draft', 'published'] THEN
          RAISE EXCEPTION 'Incompatible enum public.enum_blog_series_status: expected [draft, published], got %', actual_labels;
        END IF;
      END IF;
    END
    $blog_series_enums$;

    CREATE TABLE IF NOT EXISTS "blog_series" (
      "id" serial PRIMARY KEY NOT NULL,
      "title" varchar NOT NULL,
      "slug" varchar NOT NULL,
      "description" varchar NOT NULL,
      "progress" "enum_blog_series_progress" DEFAULT 'ongoing',
      "featured" boolean DEFAULT false,
      "sort_order" numeric DEFAULT 0,
      "status" "enum_blog_series_status" DEFAULT 'draft',
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );

    ALTER TABLE "blog" ADD COLUMN IF NOT EXISTS "series_id" integer;
    ALTER TABLE "blog" ADD COLUMN IF NOT EXISTS "series_order" numeric;
    ALTER TABLE "payload_locked_documents_rels"
      ADD COLUMN IF NOT EXISTS "blog_series_id" integer;

    ${sql.raw(BLOG_SERIES_COLUMNS_ASSERT_SQL)}

    DO $install_series_foreign_keys$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conrelid = 'public.blog'::regclass
           AND conname = 'blog_series_id_blog_series_id_fk'
      ) THEN
        ALTER TABLE "blog"
          ADD CONSTRAINT "blog_series_id_blog_series_id_fk"
          FOREIGN KEY ("series_id") REFERENCES "public"."blog_series"("id")
          ON DELETE set null ON UPDATE no action;
      END IF;

      IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conrelid = 'public.payload_locked_documents_rels'::regclass
           AND conname = 'payload_locked_documents_rels_blog_series_fk'
      ) THEN
        ALTER TABLE "payload_locked_documents_rels"
          ADD CONSTRAINT "payload_locked_documents_rels_blog_series_fk"
          FOREIGN KEY ("blog_series_id") REFERENCES "public"."blog_series"("id")
          ON DELETE cascade ON UPDATE no action;
      END IF;
    END
    $install_series_foreign_keys$;

    ${sql.raw(BLOG_SERIES_FOREIGN_KEYS_ASSERT_SQL)}

    CREATE UNIQUE INDEX IF NOT EXISTS "blog_series_slug_idx"
      ON "blog_series" USING btree ("slug");
    CREATE INDEX IF NOT EXISTS "blog_series_updated_at_idx"
      ON "blog_series" USING btree ("updated_at");
    CREATE INDEX IF NOT EXISTS "blog_series_created_at_idx"
      ON "blog_series" USING btree ("created_at");
    CREATE INDEX IF NOT EXISTS "blog_series_idx"
      ON "blog" USING btree ("series_id");
    CREATE INDEX IF NOT EXISTS "payload_locked_documents_rels_blog_series_id_idx"
      ON "payload_locked_documents_rels" USING btree ("blog_series_id");

    ${sql.raw(BLOG_SERIES_INDEXES_ASSERT_SQL)}
  `);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "payload_locked_documents_rels"
      DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_blog_series_fk";
    ALTER TABLE "blog"
      DROP CONSTRAINT IF EXISTS "blog_series_id_blog_series_id_fk";

    ALTER TABLE "payload_locked_documents_rels"
      DROP COLUMN IF EXISTS "blog_series_id";
    ALTER TABLE "blog"
      DROP COLUMN IF EXISTS "series_order",
      DROP COLUMN IF EXISTS "series_id";

    DROP TABLE IF EXISTS "blog_series";
    DROP TYPE IF EXISTS "enum_blog_series_status";
    DROP TYPE IF EXISTS "enum_blog_series_progress";
  `);
}
