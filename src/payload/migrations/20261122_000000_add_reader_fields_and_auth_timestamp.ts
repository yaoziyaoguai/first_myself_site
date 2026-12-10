import {
  sql,
  type MigrateDownArgs,
  type MigrateUpArgs,
} from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "reset_password_requested_at" timestamp(3) with time zone;
    ALTER TABLE "comments"
      ADD COLUMN IF NOT EXISTS "is_author_role" boolean DEFAULT false;

    CREATE TABLE IF NOT EXISTS "projects_rels" (
      "id" serial PRIMARY KEY NOT NULL,
      "order" integer,
      "parent_id" integer NOT NULL,
      "path" varchar NOT NULL,
      "blog_id" integer
    );

    DO $reader_fields_validate_and_fks$
    DECLARE
      spec record;
      actual_udt text;
      actual_nullable text;
      fk_target oid;
      fk_deltype "char";
      fk_src_col text;
      fk_dst_col text;
    BEGIN
      FOR spec IN
        SELECT *
          FROM (
            VALUES
              ('users', 'reset_password_requested_at', 'timestamptz', 'YES'),
              ('comments', 'is_author_role', 'bool', 'ANY'),
              ('projects_rels', 'id', 'int4', 'NO'),
              ('projects_rels', 'order', 'int4', 'YES'),
              ('projects_rels', 'parent_id', 'int4', 'NO'),
              ('projects_rels', 'path', 'varchar', 'NO'),
              ('projects_rels', 'blog_id', 'int4', 'YES')
          ) AS t(table_name, column_name, expected_udt, expected_nullable)
      LOOP
        SELECT c.udt_name, c.is_nullable
          INTO actual_udt, actual_nullable
          FROM information_schema.columns c
         WHERE c.table_schema = 'public'
           AND c.table_name = spec.table_name
           AND c.column_name = spec.column_name;

        IF actual_udt IS NULL THEN
          RAISE EXCEPTION 'Missing column public.%.%', spec.table_name, spec.column_name;
        END IF;
        IF actual_udt <> spec.expected_udt THEN
          RAISE EXCEPTION 'Incompatible type on public.%.%: expected %, got %',
            spec.table_name, spec.column_name, spec.expected_udt, actual_udt;
        END IF;
        IF spec.expected_nullable <> 'ANY' AND actual_nullable <> spec.expected_nullable THEN
          RAISE EXCEPTION 'Incompatible nullability on public.%.%: expected is_nullable=%, got %',
            spec.table_name, spec.column_name, spec.expected_nullable, actual_nullable;
        END IF;
      END LOOP;

      IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint c
          JOIN pg_attribute a
            ON a.attrelid = c.conrelid
           AND a.attnum = c.conkey[1]
         WHERE c.conrelid = 'public.projects_rels'::regclass
           AND c.contype = 'p'
           AND array_length(c.conkey, 1) = 1
           AND a.attname = 'id'
      ) THEN
        RAISE EXCEPTION 'Missing or incompatible primary key on public.projects_rels(id)';
      END IF;

      IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conrelid = 'public.projects_rels'::regclass
           AND conname = 'projects_rels_parent_fk'
      ) THEN
        ALTER TABLE "projects_rels"
          ADD CONSTRAINT "projects_rels_parent_fk"
          FOREIGN KEY ("parent_id") REFERENCES "public"."projects"("id")
          ON DELETE cascade ON UPDATE no action;
      END IF;

      SELECT c.confrelid, c.confdeltype, src.attname, dst.attname
        INTO fk_target, fk_deltype, fk_src_col, fk_dst_col
        FROM pg_constraint c
        LEFT JOIN pg_attribute src
          ON src.attrelid = c.conrelid
         AND array_length(c.conkey, 1) = 1
         AND src.attnum = c.conkey[1]
        LEFT JOIN pg_attribute dst
          ON dst.attrelid = c.confrelid
         AND array_length(c.confkey, 1) = 1
         AND dst.attnum = c.confkey[1]
       WHERE c.conrelid = 'public.projects_rels'::regclass
         AND c.conname = 'projects_rels_parent_fk'
         AND c.contype = 'f';

      IF fk_target IS DISTINCT FROM 'public.projects'::regclass
         OR fk_deltype IS DISTINCT FROM 'c'
         OR fk_src_col IS DISTINCT FROM 'parent_id'
         OR fk_dst_col IS DISTINCT FROM 'id' THEN
        RAISE EXCEPTION 'Incompatible foreign key projects_rels_parent_fk on public.projects_rels';
      END IF;

      IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conrelid = 'public.projects_rels'::regclass
           AND conname = 'projects_rels_blog_fk'
      ) THEN
        ALTER TABLE "projects_rels"
          ADD CONSTRAINT "projects_rels_blog_fk"
          FOREIGN KEY ("blog_id") REFERENCES "public"."blog"("id")
          ON DELETE cascade ON UPDATE no action;
      END IF;

      SELECT c.confrelid, c.confdeltype, src.attname, dst.attname
        INTO fk_target, fk_deltype, fk_src_col, fk_dst_col
        FROM pg_constraint c
        LEFT JOIN pg_attribute src
          ON src.attrelid = c.conrelid
         AND array_length(c.conkey, 1) = 1
         AND src.attnum = c.conkey[1]
        LEFT JOIN pg_attribute dst
          ON dst.attrelid = c.confrelid
         AND array_length(c.confkey, 1) = 1
         AND dst.attnum = c.confkey[1]
       WHERE c.conrelid = 'public.projects_rels'::regclass
         AND c.conname = 'projects_rels_blog_fk'
         AND c.contype = 'f';

      IF fk_target IS DISTINCT FROM 'public.blog'::regclass
         OR fk_deltype IS DISTINCT FROM 'c'
         OR fk_src_col IS DISTINCT FROM 'blog_id'
         OR fk_dst_col IS DISTINCT FROM 'id' THEN
        RAISE EXCEPTION 'Incompatible foreign key projects_rels_blog_fk on public.projects_rels';
      END IF;
    END
    $reader_fields_validate_and_fks$;

    CREATE INDEX IF NOT EXISTS "projects_rels_order_idx"
      ON "projects_rels" USING btree ("order");
    CREATE INDEX IF NOT EXISTS "projects_rels_parent_idx"
      ON "projects_rels" USING btree ("parent_id");
    CREATE INDEX IF NOT EXISTS "projects_rels_path_idx"
      ON "projects_rels" USING btree ("path");
    CREATE INDEX IF NOT EXISTS "projects_rels_blog_id_idx"
      ON "projects_rels" USING btree ("blog_id");

    DO $projects_rels_indexes$
    DECLARE
      idx record;
      matched boolean;
    BEGIN
      FOR idx IN
        SELECT *
          FROM (
            VALUES
              ('projects_rels_order_idx', 'order'),
              ('projects_rels_parent_idx', 'parent_id'),
              ('projects_rels_path_idx', 'path'),
              ('projects_rels_blog_id_idx', 'blog_id')
          ) AS t(index_name, expected_col)
      LOOP
        SELECT EXISTS (
          SELECT 1
            FROM pg_index ix
            JOIN pg_class ic ON ic.oid = ix.indexrelid
            JOIN pg_namespace n ON n.oid = ic.relnamespace
            JOIN pg_attribute a
              ON a.attrelid = ix.indrelid
             AND a.attnum = ix.indkey[0]
           WHERE n.nspname = 'public'
             AND ic.relname = idx.index_name
             AND ix.indrelid = 'public.projects_rels'::regclass
             AND ix.indnkeyatts = 1
             AND ix.indpred IS NULL
             AND ix.indexprs IS NULL
             AND a.attname = idx.expected_col
        )
        INTO matched;

        IF NOT matched THEN
          RAISE EXCEPTION 'Incompatible index definition for public.%', idx.index_name;
        END IF;
      END LOOP;
    END
    $projects_rels_indexes$;
  `);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP TABLE IF EXISTS "projects_rels";
    ALTER TABLE "comments" DROP COLUMN IF EXISTS "is_author_role";
    ALTER TABLE "users" DROP COLUMN IF EXISTS "reset_password_requested_at";
  `);
}
