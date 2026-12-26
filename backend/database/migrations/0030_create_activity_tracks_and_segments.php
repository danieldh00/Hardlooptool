<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * activity_tracks: a thinned GPS line per activity for the screens that look at many trainings at once. Derived from
 * activity_streams, so it can always be rebuilt. segments: stretches the user times himself on.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('activity_tracks', function (Blueprint $table) {
            $table->uuid('activity_id')->primary();
            $table->foreign('activity_id')->references('id')->on('activities')->cascadeOnDelete();
            // Grows with every write, so a device can ask for what it does not have yet.
            $table->bigInteger('version')->index();
            $table->timestampTz('built_at', 3);
            $table->text('points');
        });
        Schema::create('segments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 60);
            $table->string('sport', 20);
            $table->integer('distance_m');
            $table->text('points');
            $table->timestampTz('created_at', 3);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('segments');
        Schema::dropIfExists('activity_tracks');
    }
};
