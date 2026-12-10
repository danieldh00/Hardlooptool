<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Bearer tokens of the admin API (/api/admin/v1). Only the SHA-256 of a token is stored, never the token itself.
 * Same format as the previous app (hlt_ + 43 characters), so tokens can be carried over with their hash.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('admin_tokens', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 60);
            $table->string('scope', 5);
            $table->string('token_hash', 64)->unique();
            $table->string('hint', 4);
            $table->timestampTz('created_at');
            $table->timestampTz('revoked_at')->nullable();
            $table->uuid('rotated_to')->nullable();
            $table->timestampTz('last_used_at')->nullable();
            $table->timestampTz('last_sync_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('admin_tokens');
    }
};
