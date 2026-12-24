<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Sport of a training and of a logged session (run, ride, swim, walk, hike, strength, mobility, other).
 * Nullable on purpose (expand only): null means run, so rows from before this field and the previous image keep working.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('history', function (Blueprint $table) {
            $table->string('sport', 16)->nullable();
        });
        Schema::table('trainings', function (Blueprint $table) {
            $table->string('sport', 16)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('trainings', function (Blueprint $table) {
            $table->dropColumn('sport');
        });
        Schema::table('history', function (Blueprint $table) {
            $table->dropColumn('sport');
        });
    }
};
