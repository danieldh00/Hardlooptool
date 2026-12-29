<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Moment the user hid an activity; null = not hidden. A hidden row is also `deleted`, but keeps its data (ADR 0033).
 * Nullable and additive, so the previous image keeps working against the new schema.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('activities', function (Blueprint $table) {
            $table->timestampTz('hidden_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('activities', function (Blueprint $table) {
            $table->dropColumn('hidden_at');
        });
    }
};
