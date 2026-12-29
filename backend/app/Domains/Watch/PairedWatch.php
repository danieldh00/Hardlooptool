<?php

namespace App\Domains\Watch;

use App\Domains\Integrations\IntegrationStore;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

/**
 * The Garmin watch that may fetch trainings and routes. The watch asks for a code and shows it; whoever is signed in types
 * it in the app. From then on the secret the watch got with the code is valid. The server keeps only its hash.
 */
final class PairedWatch
{
    public const CODE_MINUTES = 10;

    private const PROVIDER = 'garmin-watch';

    private const PENDING = 'garmin-watch-code:';

    private const TRIES = 5;

    public function __construct(private readonly IntegrationStore $store) {}

    /**
     * @return array{code: string, token: string}|null null when no free code was found
     */
    public function begin(): ?array
    {
        $token = 'fenix_'.Str::random(40);
        for ($i = 0; $i < self::TRIES; $i++) {
            $code = (string) random_int(100_000, 999_999);
            if (Cache::add(self::PENDING.$code, hash('sha256', $token), now()->addMinutes(self::CODE_MINUTES))) {
                return ['code' => $code, 'token' => $token];
            }
        }

        return null;
    }

    /** Links the watch that shows this code, in the place of an earlier one. False when the code is wrong or too old. */
    public function claim(string $code): bool
    {
        $hash = Cache::pull(self::PENDING.$code);
        if (! is_string($hash)) {
            return false;
        }
        $this->store->put(self::PROVIDER, ['tokenHash' => $hash, 'pairedAt' => now()->getTimestampMs()]);

        return true;
    }

    public function knows(?string $token): bool
    {
        $hash = $this->store->get(self::PROVIDER)['tokenHash'] ?? null;

        return is_string($token) && is_string($hash) && hash_equals($hash, hash('sha256', $token));
    }

    /** When the watch was linked, in ms; null without a watch. */
    public function since(): ?int
    {
        $at = $this->store->get(self::PROVIDER)['pairedAt'] ?? null;

        return is_int($at) ? $at : null;
    }

    public function forget(): void
    {
        $this->store->forget(self::PROVIDER);
    }
}
