<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Garmin Connect data per day and kind (sleep, hrv, stress, body_battery, summary), as returned by the
 * Garmin Personal API. One row per kind and day; a new sync replaces the payload.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('garmin_days', function (Blueprint $table) {
            $table->uuid('id')->primary()->default(DB::raw('gen_random_uuid()'));
            $table->string('kind', 24);
            $table->date('day');
            $table->jsonb('payload');
            $table->timestampTz('fetched_at');
            $table->unique(['kind', 'day']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('garmin_days');
    }
};
