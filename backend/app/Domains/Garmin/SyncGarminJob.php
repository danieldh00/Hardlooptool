<?php

namespace App\Domains\Garmin;

use App\Domains\Integrations\IntegrationLog;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Foundation\Queue\Queueable;

/** Background Garmin sync: every hour at least the last three days of health data and activities (GarminCoverage), the first time all activities. */
final class SyncGarminJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use Queueable;

    public int $tries = 1;

    /** Below the queue's retry_after (90 s). */
    public int $timeout = 85;

    public int $uniqueFor = 300;

    public function handle(GarminKey $key, GarminRefresh $refresh, IntegrationLog $log): void
    {
        if ($key->get() === null || ($key->daysLeft() !== null && $key->daysLeft() < 0)) {
            return;
        }
        try {
            $refresh->run(3, background: true);
        } catch (GarminException $e) {
            $log->write('garmin', 'error', 'Sync mislukt: '.$e->getMessage());
        }
    }
}
