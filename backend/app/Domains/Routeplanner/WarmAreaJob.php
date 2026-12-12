<?php

namespace App\Domains\Routeplanner;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Foundation\Queue\Queueable;
use RuntimeException;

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

    public function handle(RouteTiles $tiles, WarmAreaStatus $status): void
    {
        $covering = $tiles->covering($this->lat, $this->lon, $this->radius);
        $previous = $status->get();
        $total = count($covering);

        try {
            $result = $tiles->fill($covering);
        } catch (RuntimeException $error) {
            $this->again($status, $total, $previous['missing'] ?? $total, $this->stalled + 1, mb_substr($error->getMessage(), 0, 200));

            return;
        }

        if ($result['missing'] === 0) {
            $status->put('done', $total, 0, $this->radius);

            return;
        }
        $this->again($status, $total, $result['missing'], $result['fetched'] === 0 ? $this->stalled + 1 : 0);
    }

    private function again(WarmAreaStatus $status, int $total, int $missing, int $stalled, ?string $error = null): void
    {
        if ($stalled >= 3) {
            $status->put('failed', $total, $missing, $this->radius, $stalled, $error);

            return;
        }
        $status->put('running', $total, $missing, $this->radius, $stalled, $error);
        self::dispatch($this->lat, $this->lon, $this->radius, $stalled)->delay(now()->addSeconds($stalled > 0 ? 20 : 2));
    }

    /** A crash outside the handled errors (memory, timeout): shown in the status instead of a run that seems to hang. */
    public function failed(\Throwable $error): void
    {
        app(WarmAreaStatus::class)->put('failed', 0, 0, $this->radius, 3, mb_substr($error->getMessage(), 0, 200));
    }
}
