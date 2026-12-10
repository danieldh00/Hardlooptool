<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Trainings of the offline-first sync contract. Shared data (no user column).
 * legacy_id is the id the clients know (also the id of the previous app); id is its version-5 uuid.
 * Deleting is a tombstone (deleted = true); then only the meta columns are filled.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('trainings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('legacy_id', 64)->unique();
            $table->timestampTz('updated_at', 3);
            $table->timestampTz('changed_at', 3);
            $table->boolean('deleted')->default(false);
            $table->string('name', 80)->nullable();
            $table->jsonb('items')->nullable();
            $table->text('notes')->nullable();
            $table->string('from_preset', 40)->nullable();
            $table->string('plan_id', 40)->nullable();
            $table->jsonb('planned_dates')->nullable();
            $table->jsonb('planned_times')->nullable();

            $table->index(['changed_at', 'legacy_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('trainings');
    }
};
