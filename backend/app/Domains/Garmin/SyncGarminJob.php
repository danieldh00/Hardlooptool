<?php

namespace App\Domains\Garmin;

use App\Domains\Integrations\IntegrationLog;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Foundation\Queue\Queueable;

/** Background Garmin sync: every hour the last three days, as a safety net next to the manual button. */
final class SyncGarminJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use Queueable;

    public int $tries = 1;

    public int $uniqueFor = 300;

    public function handle(GarminKey $key, GarminSync $sync, IntegrationLog $log): void
    {
        if ($key->get() === null || ($key->daysLeft() !== null && $key->daysLeft() < 0)) {
            return;
        }
        try {
            $sync->sync(3);
        } catch (GarminException $e) {
            $log->write('garmin', 'error', 'Sync mislukt: '.$e->getMessage());
        }
    }
}
