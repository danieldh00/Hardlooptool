<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Workouts from the Apple Watch of one account, kept apart from the shared training data (ADR 0027), and the feed that receives
 * them. Outside the sync contract on purpose: nothing here counts in statistics, programmes or records.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('person_feeds', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->unique()->constrained()->cascadeOnDelete();
            // Null when the feed is off; the row stays for the choice to share.
            $table->char('token_hash', 64)->nullable()->unique();
            // What the watch measured earlier belongs to whoever wore it before.
            $table->timestampTz('starts_at');
            $table->boolean('shared')->default(false);
            $table->timestampTz('last_received_at')->nullable();
            $table->string('last_result', 200)->nullable();
        });

        Schema::create('person_workouts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->string('sport', 16);
            $table->timestampTz('started_at');
            $table->timestampTz('ended_at');
            $table->integer('distance_m')->nullable();
            $table->smallInteger('avg_hr');
            $table->smallInteger('max_hr');
            $table->jsonb('streams');
            $table->timestampTz('received_at');
            // Removed in the app. The row stays, because the phone sends the same days again.
            $table->timestampTz('hidden_at')->nullable();

            $table->index(['user_id', 'started_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('person_workouts');
        Schema::dropIfExists('person_feeds');
    }
};
