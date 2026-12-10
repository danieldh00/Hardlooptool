<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Log of what the connections did (sync results, failures). Messages never contain tokens or secrets.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('integration_log', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('provider', 40);
            $table->string('level', 8);
            $table->string('message', 500);
            $table->timestampTz('created_at');

            $table->index(['provider', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('integration_log');
    }
};
