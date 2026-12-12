<?php

namespace App\Domains\Routeplanner;

use RuntimeException;

/**
 * One round of the area preload: fills what the time budget allows, records the progress and says whether another round is
 * needed. Used by the background job and by the page itself when the queue does not pick the job up.
 *
 * @phpstan-import-type Status from WarmAreaStatus
 */
final class WarmAreaRunner
{
    public function __construct(private readonly RouteTiles $tiles, private readonly WarmAreaStatus $status) {}

    /**
     * @return array{status: Status, again: bool}
     */
    public function round(float $lat, float $lon, int $radius, int $stalled): array
    {
        $covering = $this->tiles->covering($lat, $lon, $radius);
        $total = count($covering);
        $previous = $this->status->get();

        try {
            $result = $this->tiles->fill($covering);
        } catch (RuntimeException $error) {
            return $this->next($total, $previous['missing'] ?? $total, $radius, $stalled + 1, mb_substr($error->getMessage(), 0, 200));
        }

        if ($result['missing'] === 0) {
            return ['status' => $this->status->put('done', $total, 0, $radius), 'again' => false];
        }

        return $this->next($total, $result['missing'], $radius, $result['fetched'] === 0 ? $stalled + 1 : 0, null);
    }

    /**
     * @return array{status: Status, again: bool}
     */
    private function next(int $total, int $missing, int $radius, int $stalled, ?string $error): array
    {
        if ($stalled >= 3) {
            return ['status' => $this->status->put('failed', $total, $missing, $radius, $stalled, $error), 'again' => false];
        }

        return ['status' => $this->status->put('running', $total, $missing, $radius, $stalled, $error), 'again' => true];
    }
}
