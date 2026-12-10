<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Verbatim copy of every record the legacy import read, so no field (also unknown ones) is ever lost.
 * Keyed by a hash of the content: re-running the import adds nothing.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('legacy_records', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('collection', 32);
            $table->string('legacy_id', 64)->nullable();
            $table->string('status', 16);
            $table->jsonb('record');
            $table->timestampTz('imported_at', 3);
            $table->index(['collection', 'legacy_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('legacy_records');
    }
};
