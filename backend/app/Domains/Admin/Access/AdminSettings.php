<?php

namespace App\Domains\Admin\Access;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Small key-value store of the admin area (table admin_settings). Holds the hash of the admin password.
 */
final class AdminSettings
{
    public const PASSWORD_HASH = 'admin_password';

    public function get(string $key): ?string
    {
        $value = DB::table('admin_settings')->where('key', $key)->value('value');

        return is_string($value) ? $value : null;
    }

    public function put(string $key, string $value): void
    {
        DB::table('admin_settings')->upsert([['key' => $key, 'value' => $value, 'updated_at' => Carbon::now()]], ['key'], ['value', 'updated_at']);
    }
}
