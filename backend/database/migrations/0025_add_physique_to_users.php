<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Build of the person behind the account, all optional: the athlete is drawn to scale, the year of birth gives an
 * estimate of the maximum heart rate and the weight one of the energy used.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->smallInteger('height_cm')->nullable();
            $table->smallInteger('inseam_cm')->nullable();
            $table->smallInteger('birth_year')->nullable();
            $table->smallInteger('weight_kg')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['height_cm', 'inseam_cm', 'birth_year', 'weight_kg']);
        });
    }
};
