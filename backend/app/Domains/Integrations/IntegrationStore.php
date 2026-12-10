<?php

namespace App\Domains\Integrations;

use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Encrypted key/value storage for the external connections (table integrations).
 * A value that cannot be decrypted (other application key) reads as absent: the user connects again.
 */
final class IntegrationStore
{
    /**
     * @return array<mixed, mixed>|null
     */
    public function get(string $provider): ?array
    {
        $payload = DB::table('integrations')->where('provider', $provider)->value('payload');
        if (! is_string($payload)) {
            return null;
        }
        try {
            $decoded = json_decode(Crypt::decryptString($payload), true, 16, JSON_THROW_ON_ERROR);
        } catch (DecryptException|\JsonException) {
            return null;
        }

        return is_array($decoded) ? $decoded : null;
    }

    /**
     * @param  array<mixed, mixed>  $value
     */
    public function put(string $provider, array $value): void
    {
        DB::table('integrations')->upsert(
            [['id' => (string) Str::uuid(), 'provider' => $provider, 'payload' => Crypt::encryptString(json_encode($value, JSON_THROW_ON_ERROR)), 'updated_at' => now()]],
            ['provider'],
            ['payload', 'updated_at'],
        );
    }

    public function forget(string $provider): void
    {
        DB::table('integrations')->where('provider', $provider)->delete();
    }
}
