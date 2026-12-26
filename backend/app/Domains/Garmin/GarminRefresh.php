<?php

namespace App\Domains\Garmin;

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
    ) {}

    /**
     * @return array{stored: int, activities: int}
     *
     * @throws GarminException the first failure, after both were tried
     */
    public function run(int $days, bool $background = false): array
    {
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
            throw $failure;
        }

        return ['stored' => $stored, 'activities' => $activities];
    }
}
