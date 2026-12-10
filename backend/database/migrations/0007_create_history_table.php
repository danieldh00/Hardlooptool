<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Run history including the training diary (RPE, note, pain). Shared data (no user column).
 * training_ref and activity_ref are client ids without foreign key: a run outlives its training,
 * and 'preset-<id>' points to a built-in training.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('history', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('legacy_id', 64)->unique();
            $table->timestampTz('updated_at', 3);
            $table->timestampTz('changed_at', 3);
            $table->boolean('deleted')->default(false);
            $table->string('training_ref', 64)->nullable();
            $table->string('name', 80)->nullable();
            $table->timestampTz('started_at', 3)->nullable();
            $table->integer('elapsed_s')->nullable();
            $table->integer('planned_s')->nullable();
            $table->boolean('completed')->nullable();
            $table->smallInteger('rpe')->nullable();
            $table->string('note', 500)->nullable();
            $table->string('pain_area', 20)->nullable();
            $table->smallInteger('pain_level')->nullable();
            $table->integer('distance_m')->nullable();
            $table->smallInteger('avg_hr')->nullable();
            $table->jsonb('step_log')->nullable();
            $table->string('activity_ref', 64)->nullable();

            $table->index(['changed_at', 'legacy_id']);
            $table->index('started_at');
            $table->index('training_ref');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('history');
    }
};
