<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Update requests from the app (Settings > Version and update). The app only writes a row with status `pending`; a
 * server task on the host (ops/servertaken/0011) picks it up, runs the stack update and writes the outcome back.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('update_requests', function (Blueprint $table) {
            $table->uuid('id')->primary()->default(DB::raw('gen_random_uuid()'));
            $table->uuid('requested_by')->nullable();
            $table->string('status', 16)->default('pending');
            $table->string('from_version', 64);
            $table->text('message')->nullable();
            $table->timestampTz('requested_at');
            $table->timestampTz('started_at')->nullable();
            $table->timestampTz('finished_at')->nullable();
            $table->index(['status', 'requested_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('update_requests');
    }
};
