<?php

namespace App\Domains\Garmin;

use App\Domains\Integrations\IntegrationHealth;
use App\Domains\Integrations\IntegrationStore;
use Carbon\CarbonImmutable;

/**
 * The user's own Garmin Personal API key, stored encrypted in the integrations table.
 * The key itself never goes to the browser: only whether it exists and when it expires.
 */
final class GarminKey
{
    private const PROVIDER = 'garmin-key';

    /** Access token derived from the key (see GarminClient): invalid as soon as the key changes. */
    private const TOKEN = 'garmin-token';

    public function __construct(
        private readonly IntegrationStore $store,
        private readonly IntegrationHealth $health,
    ) {}

    public function get(): ?string
    {
        $key = $this->store->get(self::PROVIDER)['key'] ?? null;

        return is_string($key) && $key !== '' ? $key : null;
    }

    /** Date (Y-m-d) on which the key stops working, as entered by the user. */
    public function expiresOn(): ?string
    {
        $date = $this->store->get(self::PROVIDER)['expiresOn'] ?? null;

        return is_string($date) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) === 1 ? $date : null;
    }

    public function save(string $key, ?string $expiresOn): void
    {
        $this->store->put(self::PROVIDER, ['key' => $key, 'expiresOn' => $expiresOn]);
        $this->store->forget(self::TOKEN);
        $this->health->clearError('garmin');
    }

    public function remove(): void
    {
        $this->store->forget(self::PROVIDER);
        $this->store->forget(self::TOKEN);
        $this->store->forget(GarminActivities::STORE);
        $this->health->forget('garmin');
    }

    /** Whole days until expiry (negative when expired), null when no date is known. */
    public function daysLeft(): ?int
    {
        $date = $this->expiresOn();
        if ($date === null) {
            return null;
        }

        return (int) CarbonImmutable::now('Europe/Amsterdam')->startOfDay()
            ->diffInDays(CarbonImmutable::parse($date, 'Europe/Amsterdam')->startOfDay(), false);
    }
}
