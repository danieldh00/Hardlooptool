<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Whose workouts a feed delivers, when that is another account than the one that made the feed (ADR 0028). Null: the maker's own.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('person_feeds', function (Blueprint $table) {
            $table->foreignUuid('receiver_id')->nullable()->index()->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('person_feeds', function (Blueprint $table) {
            $table->dropConstrainedForeignId('receiver_id');
        });
    }
};
