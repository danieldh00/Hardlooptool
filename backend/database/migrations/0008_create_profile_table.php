<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The runner profile: one shared record (legacy_id 'athlete'), no user column.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('profile', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('legacy_id', 64)->unique();
            $table->timestampTz('updated_at', 3);
            $table->timestampTz('changed_at', 3);
            $table->boolean('deleted')->default(false);
            $table->integer('race_distance_m')->nullable();
            $table->integer('race_time_s')->nullable();
            $table->smallInteger('max_hr')->nullable();
            $table->smallInteger('rest_hr')->nullable();
            $table->integer('goal_distance_m')->nullable();
            $table->integer('goal_time_s')->nullable();
            $table->smallInteger('days_per_week')->nullable();
            $table->date('race_date')->nullable();
            $table->date('goal_date')->nullable();
            $table->string('goal_name', 60)->nullable();
            $table->string('active_program', 40)->nullable();

            $table->index(['changed_at', 'legacy_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('profile');
    }
};
