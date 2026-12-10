<?php

namespace App\Domains\Strava;

use App\Domains\Integrations\IntegrationLog;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Foundation\Queue\Queueable;

/** Background Strava sync: hourly from the scheduler and shortly after a webhook message. */
final class SyncStravaJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use Queueable;

    public int $tries = 1;

    public int $uniqueFor = 300;

    public function handle(StravaSync $sync, StravaClient $client, IntegrationLog $log): void
    {
        if ($client->tokens() === null) {
            return;
        }
        try {
            $sync->sync();
        } catch (StravaException $e) {
            $log->write('strava', 'error', 'Sync mislukt: '.$e->getMessage());
        }
    }
}
