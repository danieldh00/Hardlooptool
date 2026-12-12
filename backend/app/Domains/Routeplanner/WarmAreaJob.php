<?php

namespace App\Domains\Routeplanner;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Foundation\Queue\Queueable;

/**
 * Background preload of the road tiles of a circle: one round of RouteTiles::fill per job run, then the job queues itself
 * again until nothing is missing (or three rounds in a row made no progress). Keeps going when the app is closed.
 */
final class WarmAreaJob implements ShouldQueue
{
    use Dispatchable;
    use Queueable;

    public int $tries = 1;

    public int $timeout = 80;

    public function __construct(
        public readonly float $lat,
        public readonly float $lon,
        public readonly int $radius,
        public readonly int $stalled = 0,
    ) {}

    public function handle(WarmAreaRunner $runner): void
    {
        $result = $runner->round($this->lat, $this->lon, $this->radius, $this->stalled);
        if ($result['again']) {
            self::dispatch($this->lat, $this->lon, $this->radius, $result['status']['stalled'])->delay(now()->addSeconds($result['status']['stalled'] > 0 ? 20 : 2));
        }
    }

    /** A crash outside the handled errors (memory, timeout): shown in the status instead of a run that seems to hang. */
    public function failed(\Throwable $error): void
    {
        app(WarmAreaStatus::class)->put('failed', 0, 0, $this->radius, 3, mb_substr($error->getMessage(), 0, 200));
    }
}
