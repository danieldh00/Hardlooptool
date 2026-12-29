<?php

namespace App\Domains\Garmin;

use App\Domains\Integrations\IntegrationHealth;

/** One Garmin refresh: health data per day, activities and their details. When one of the two fails, the other is still stored. */
final class GarminRefresh
{
    /** One download per activity: few while someone is waiting, more in the background. */
    private const DETAILS = 5;

    private const BACKGROUND_DETAILS = 25;

    public function __construct(
        private readonly GarminSync $days,
        private readonly GarminActivities $activities,
        private readonly GarminDetails $details,
        private readonly GarminCoverage $coverage,
        private readonly IntegrationHealth $health,
    ) {}

    /**
     * In the background $days is the least; after a gap it asks for everything since then.
     *
     * @return array{stored: int, activities: int}
     *
     * @throws GarminException the first failure, after both were tried
     */
    public function run(int $days, bool $background = false): array
    {
        $needed = $this->coverage->daysNeeded();
        $days = $background ? max($days, $needed) : $days;
        $failure = null;
        $activities = 0;
        $stored = 0;
        try {
            $activities = $background ? $this->activities->syncInBackground($days) : $this->activities->sync($days);
        } catch (GarminException $e) {
            $failure = $e;
        }
        // A refused key or a reached limit fails for the health data as well: do not ask again.
        if ($failure === null || ! in_array($failure->errorCode, ['not_connected', 'key_rejected', 'rate_limited'], true)) {
            try {
                $stored = $this->days->sync($days);
            } catch (GarminException $e) {
                $failure ??= $e;
            }
        }
        if ($failure === null) {
            $this->details->fetchMissing($background ? self::BACKGROUND_DETAILS : self::DETAILS);
        }
        if ($failure !== null) {
            // Waiting for the Strava import is not a failure of the connection.
            if ($failure->errorCode !== 'busy') {
                $this->health->failed('garmin', $failure->getMessage());
            }
            throw $failure;
        }
        $this->health->succeeded('garmin');
        if ($days >= $needed) {
            $this->coverage->complete();
        }

        return ['stored' => $stored, 'activities' => $activities];
    }
}
