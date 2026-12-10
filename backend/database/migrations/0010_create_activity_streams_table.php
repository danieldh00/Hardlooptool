<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Per-second data of an activity, only for the analysis; never part of the sync snapshot.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('activity_streams', function (Blueprint $table) {
            $table->uuid('activity_id')->primary();
            $table->foreign('activity_id')->references('id')->on('activities')->cascadeOnDelete();
            $table->timestampTz('updated_at', 3);
            $table->jsonb('data');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('activity_streams');
    }
};
