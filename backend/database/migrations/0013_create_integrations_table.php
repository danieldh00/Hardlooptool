<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row per external connection (strava, strava-config, strava-webhook, graph, graph-config, push).
 * The payload is always encrypted with the application key: tokens and secrets never sit in plain text.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('integrations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('provider', 40)->unique();
            $table->text('payload');
            $table->timestampTz('updated_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('integrations');
    }
};
