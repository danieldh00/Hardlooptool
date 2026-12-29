<?php

namespace App\Domains\Garmin;

use App\Domains\Integrations\IntegrationStore;
use Carbon\CarbonImmutable;

/**
 * How many days a refresh has to ask for so that nothing is missed. After an outage or a new key that is everything since the
 * last complete refresh; after a holiday in which the watch did not reach the phone it is everything since its last measurement.
 */
final class GarminCoverage
{
    private const STORE = 'garmin-coverage';

    private const TZ = 'Europe/Amsterdam';

    /** A watch sometimes delivers a training a day or two late. */
    private const MARGIN_DAYS = 3;

    /** Without a known last time: a month, one extra request per kind. */
    private const UNKNOWN_DAYS = 30;

    private const MAX_DAYS = 90;

    /** A watch that is no longer worn must not make every hourly refresh a long one. */
    private const MAX_WATCH_DAYS = 35;

    public function __construct(
        private readonly IntegrationStore $store,
        private readonly GarminDays $days,
    ) {}

    public function daysNeeded(): int
    {
        $complete = $this->store->get(self::STORE)['day'] ?? null;
        $sinceComplete = is_string($complete) ? self::daysSince($complete) + self::MARGIN_DAYS : self::UNKNOWN_DAYS;
        $measured = $this->days->latestMeasuredDay();
        $sinceMeasured = $measured === null ? 0 : min(self::MAX_WATCH_DAYS, self::daysSince($measured) + self::MARGIN_DAYS);

        return max(self::MARGIN_DAYS, min(self::MAX_DAYS, max($sinceComplete, $sinceMeasured)));
    }

    /** Remembers that everything up to today is in. */
    public function complete(): void
    {
        $this->store->put(self::STORE, ['day' => CarbonImmutable::now(self::TZ)->format('Y-m-d')]);
    }

    private static function daysSince(string $day): int
    {
        return max(0, (int) CarbonImmutable::parse($day, self::TZ)->startOfDay()->diffInDays(CarbonImmutable::now(self::TZ)->startOfDay()));
    }
}
