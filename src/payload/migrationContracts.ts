/**
 * 生产迁移共享契约校验 SQL（供历史增量迁移与前向加固迁移共用，确保新旧升级路径规则零漂移）。
 * 放在 src/payload/ 根目录而非 src/payload/migrations/，保持迁移目录仅含可执行迁移文件。
 */

export const BLOG_SERIES_COLUMNS_ASSERT_SQL = `
    DO $blog_series_columns$
    DECLARE
      spec record;
      actual_udt text;
      actual_nullable text;
    BEGIN
      FOR spec IN
        SELECT *
          FROM (
            VALUES
              ('blog_series', 'id', 'int4', 'NO'),
              ('blog_series', 'title', 'varchar', 'NO'),
              ('blog_series', 'slug', 'varchar', 'NO'),
              ('blog_series', 'description', 'varchar', 'NO'),
              ('blog_series', 'progress', 'enum_blog_series_progress', 'ANY'),
              ('blog_series', 'featured', 'bool', 'ANY'),
              ('blog_series', 'sort_order', 'numeric', 'ANY'),
              ('blog_series', 'status', 'enum_blog_series_status', 'ANY'),
              ('blog_series', 'updated_at', 'timestamptz', 'NO'),
              ('blog_series', 'created_at', 'timestamptz', 'NO'),
              ('blog', 'series_id', 'int4', 'YES'),
              ('blog', 'series_order', 'numeric', 'ANY'),
              ('payload_locked_documents_rels', 'blog_series_id', 'int4', 'YES')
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
         WHERE c.conrelid = 'public.blog_series'::regclass
           AND c.contype = 'p'
           AND array_length(c.conkey, 1) = 1
           AND a.attname = 'id'
      ) THEN
        RAISE EXCEPTION 'Missing or incompatible primary key on public.blog_series(id)';
      END IF;
    END
    $blog_series_columns$;
`;

export const BLOG_SERIES_FOREIGN_KEYS_ASSERT_SQL = `
    DO $blog_series_foreign_keys$
    DECLARE
      fk_target oid;
      fk_deltype "char";
      fk_src_col text;
      fk_dst_col text;
    BEGIN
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
       WHERE c.conrelid = 'public.blog'::regclass
         AND c.conname = 'blog_series_id_blog_series_id_fk'
         AND c.contype = 'f'
         AND c.convalidated
         AND c.confupdtype = 'a';

      IF fk_target IS DISTINCT FROM 'public.blog_series'::regclass
         OR fk_deltype IS DISTINCT FROM 'n'
         OR fk_src_col IS DISTINCT FROM 'series_id'
         OR fk_dst_col IS DISTINCT FROM 'id' THEN
        RAISE EXCEPTION 'Incompatible foreign key blog_series_id_blog_series_id_fk on public.blog';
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
       WHERE c.conrelid = 'public.payload_locked_documents_rels'::regclass
         AND c.conname = 'payload_locked_documents_rels_blog_series_fk'
         AND c.contype = 'f'
         AND c.convalidated
         AND c.confupdtype = 'a';

      IF fk_target IS DISTINCT FROM 'public.blog_series'::regclass
         OR fk_deltype IS DISTINCT FROM 'c'
         OR fk_src_col IS DISTINCT FROM 'blog_series_id'
         OR fk_dst_col IS DISTINCT FROM 'id' THEN
        RAISE EXCEPTION 'Incompatible foreign key payload_locked_documents_rels_blog_series_fk on public.payload_locked_documents_rels';
      END IF;
    END
    $blog_series_foreign_keys$;
`;

export const BLOG_SERIES_INDEXES_ASSERT_SQL = `
    DO $blog_series_indexes$
    DECLARE
      idx record;
      actual record;
    BEGIN
      FOR idx IN
        SELECT *
          FROM (
            VALUES
              ('blog_series_slug_idx', 'public.blog_series'::regclass, 'slug', true),
              ('blog_series_updated_at_idx', 'public.blog_series'::regclass, 'updated_at', false),
              ('blog_series_created_at_idx', 'public.blog_series'::regclass, 'created_at', false),
              ('blog_series_idx', 'public.blog'::regclass, 'series_id', false),
              ('payload_locked_documents_rels_blog_series_id_idx', 'public.payload_locked_documents_rels'::regclass, 'blog_series_id', false)
          ) AS t(index_name, expected_rel, expected_col, require_unique)
      LOOP
        SELECT ix.indrelid,
               ix.indisunique,
               ix.indisvalid,
               ix.indnkeyatts,
               ix.indpred IS NOT NULL AS has_pred,
               ix.indexprs IS NOT NULL AS has_exprs,
               a.attname AS col_name,
               ix.indcollation[0]::regcollation AS index_collation,
               a.attcollation::regcollation AS column_collation,
               pg_get_indexdef(ic.oid) AS index_def
          INTO actual
          FROM pg_index ix
          JOIN pg_class ic ON ic.oid = ix.indexrelid
          JOIN pg_namespace n ON n.oid = ic.relnamespace
          LEFT JOIN pg_attribute a
            ON a.attrelid = ix.indrelid
           AND a.attnum = ix.indkey[0]
         WHERE n.nspname = 'public'
           AND ic.relname = idx.index_name;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Missing index public.%: expected %(%) unique=%',
            idx.index_name,
            idx.expected_rel::text,
            idx.expected_col,
            CASE WHEN idx.require_unique THEN 'true' ELSE 'false' END;
        END IF;

        IF NOT actual.indisvalid THEN
          RAISE EXCEPTION 'Invalid index public.%: expected indisvalid=true (%)',
            idx.index_name, actual.index_def;
        END IF;

        IF actual.indrelid IS DISTINCT FROM idx.expected_rel THEN
          RAISE EXCEPTION 'Incompatible index table for public.%: expected %, got % (%)',
            idx.index_name, idx.expected_rel::text, actual.indrelid::regclass::text, actual.index_def;
        END IF;

        IF actual.indnkeyatts <> 1
           OR actual.has_pred
           OR actual.has_exprs
           OR actual.col_name IS DISTINCT FROM idx.expected_col THEN
          RAISE EXCEPTION 'Incompatible index definition for public.%: expected single non-expression full index on %(%), got %',
            idx.index_name, idx.expected_rel::text, idx.expected_col, actual.index_def;
        END IF;

        IF idx.index_name = 'blog_series_slug_idx' AND (
          actual.index_collation IS DISTINCT FROM 'pg_catalog."default"'::regcollation
          OR actual.column_collation IS DISTINCT FROM 'pg_catalog."default"'::regcollation
        ) THEN
          RAISE EXCEPTION 'Incompatible index collation for public.%: expected database default, got index % and column % (%)',
            idx.index_name, actual.index_collation, actual.column_collation, actual.index_def;
        END IF;

        -- 双向校验唯一性：要求唯一的索引不得降级为普通索引，要求普通索引的也不得附加 UNIQUE 改变业务语义
        IF actual.indisunique IS DISTINCT FROM idx.require_unique THEN
          RAISE EXCEPTION 'Incompatible index uniqueness for public.%: expected unique=%, got unique=% (%)',
            idx.index_name,
            CASE WHEN idx.require_unique THEN 'true' ELSE 'false' END,
            CASE WHEN actual.indisunique THEN 'true' ELSE 'false' END,
            actual.index_def;
        END IF;
      END LOOP;
    END
    $blog_series_indexes$;
`;

// 与 PostgreSQL 对原始建表语句的标准输出一致，供建约束、筛历史行和比对已有约束共用。
const sourceLineRange = [
  "(((source_line_start IS NULL) AND (source_line_end IS NULL)) OR",
  "((source_line_start IS NOT NULL) AND (source_line_end IS NOT NULL)",
  "AND (source_line_start >= 1) AND (source_line_end >= source_line_start)))",
].join(" ");

export const ARTICLE_CHUNKS_SOURCE_LINES_CHECK_SQL = `
    DO $article_chunks_source_lines$
    DECLARE
      existing_def text;
      validated boolean;
      violating_rows bigint;
    BEGIN
      SELECT pg_get_constraintdef(c.oid, false), c.convalidated
        INTO existing_def, validated
        FROM pg_constraint c
       WHERE c.conrelid = 'blog_agent.article_chunks'::regclass
         AND c.conname = 'article_chunks_source_lines_check';

      IF NOT FOUND THEN
        SELECT count(*) INTO violating_rows
          FROM blog_agent.article_chunks WHERE NOT (${sourceLineRange});
        IF violating_rows > 0 THEN
          RAISE EXCEPTION 'Existing rows violate blog_agent.article_chunks.article_chunks_source_lines_check: % row(s) have an invalid (source_line_start, source_line_end) pair; fix or remove them before re-running this migration', violating_rows;
        END IF;
        ALTER TABLE blog_agent.article_chunks ADD CONSTRAINT article_chunks_source_lines_check
          CHECK (${sourceLineRange});
      ELSIF NOT validated THEN
        RAISE EXCEPTION 'Unvalidated constraint blog_agent.article_chunks.article_chunks_source_lines_check: expected convalidated=true (%)', existing_def;
      ELSIF existing_def <> 'CHECK (${sourceLineRange})' THEN
        RAISE EXCEPTION 'Incompatible CHECK rule for blog_agent.article_chunks.article_chunks_source_lines_check: expected CHECK (${sourceLineRange}), got %', existing_def;
      END IF;
    END
    $article_chunks_source_lines$;
`;

const blogAgentColumnTypes = `
    DO $blog_agent_column_types$
    DECLARE
      spec record;
      actual_type text;
    BEGIN
      FOR spec IN
        SELECT * FROM (VALUES
          ('agent_context_required', 'boolean'),
          ('agent_index_status', 'character varying')
        ) AS t(column_name, expected_type)
      LOOP
        SELECT format_type(a.atttypid, a.atttypmod) INTO actual_type
          FROM pg_attribute a
         WHERE a.attrelid = 'public.blog'::regclass
           AND a.attname = spec.column_name AND NOT a.attisdropped;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Missing column public.blog.%', spec.column_name;
        ELSIF actual_type <> spec.expected_type THEN
          RAISE EXCEPTION 'Incompatible type on public.blog.%: expected %, got %',
            spec.column_name, spec.expected_type, actual_type;
        END IF;
      END LOOP;
    END
    $blog_agent_column_types$;
`;

export const LEGACY_SCHEMA_CONTRACTS_SQL = [
  blogAgentColumnTypes,
  BLOG_SERIES_COLUMNS_ASSERT_SQL,
  BLOG_SERIES_FOREIGN_KEYS_ASSERT_SQL,
  BLOG_SERIES_INDEXES_ASSERT_SQL,
  ARTICLE_CHUNKS_SOURCE_LINES_CHECK_SQL,
].join("\n");
