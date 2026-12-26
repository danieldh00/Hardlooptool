<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Training goals per week, month or year, and the user's own heart-rate zones (upper edges of zones 1 to 4).
 * Null as long as nothing is chosen.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('profile', function (Blueprint $table) {
            $table->jsonb('goals')->nullable();
            $table->jsonb('hr_zones')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('profile', function (Blueprint $table) {
            $table->dropColumn(['goals', 'hr_zones']);
        });
    }
};
