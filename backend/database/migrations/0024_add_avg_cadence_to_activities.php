<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Average cadence of an activity as Strava lists it (one leg per minute for runs and walks), so the Pas screen
 * finds the sessions with measured steps without fetching every activity.
 * Nullable and additive, so the previous image keeps working against the new schema.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('activities', function (Blueprint $table) {
            $table->integer('avg_cadence')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('activities', function (Blueprint $table) {
            $table->dropColumn('avg_cadence');
        });
    }
};
