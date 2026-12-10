<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Audit log is append-only at database level (ASVS 7.3): the runtime role `app` may insert and read, but not
 * change or remove entries. The role only exists in the Docker stack (ops/docker/db/10-roles.sh), so the
 * statement is skipped elsewhere (tests, local).
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement(<<<'SQL'
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app') THEN
                    REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM app;
                END IF;
            END $$
            SQL);
    }

    public function down(): void
    {
        DB::statement(<<<'SQL'
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app') THEN
                    GRANT UPDATE, DELETE ON audit_log TO app;
                END IF;
            END $$
            SQL);
    }
};
