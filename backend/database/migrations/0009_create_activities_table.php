<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Activities from Strava or Apple Health. Written by the server only; clients get them read-only in the snapshot.
 * Distances are metres, durations seconds.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('activities', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('legacy_id', 64)->unique();
            $table->timestampTz('updated_at', 3);
            $table->timestampTz('changed_at', 3);
            $table->boolean('deleted')->default(false);
            $table->string('source', 10)->nullable();
            $table->string('name', 120)->nullable();
            $table->string('sport', 30)->nullable();
            $table->timestampTz('started_at', 3)->nullable();
            $table->bigInteger('distance_m')->nullable();
            $table->bigInteger('moving_s')->nullable();
            $table->bigInteger('elapsed_s')->nullable();
            $table->bigInteger('elevation_m')->nullable();
            $table->bigInteger('avg_hr')->nullable();
            $table->bigInteger('max_hr')->nullable();
            $table->string('gear_ref', 40)->nullable();
            $table->jsonb('laps')->nullable();
            $table->jsonb('best_efforts')->nullable();
            $table->string('detail', 4)->nullable();

            $table->index(['changed_at', 'legacy_id']);
            $table->index('started_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('activities');
    }
};
