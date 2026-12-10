import { type MigrateUpArgs, sql } from "@payloadcms/db-postgres";
import { LEGACY_SCHEMA_CONTRACTS_SQL } from "../migrationContracts";

// 旧版加固可能已经记账，新的迁移名确保这些库也会重新校验。
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(LEGACY_SCHEMA_CONTRACTS_SQL));
}

export async function down(): Promise<void> {
  // 这些契约由历史迁移持有，回退本次复核仅撤销其迁移记录。
}
