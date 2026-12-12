<?php

namespace App\Domains\Routeplanner;

use Illuminate\Support\Facades\Cache;

/**
 * Progress of the background preload of a road area, shared by the job and the status endpoint (one run at a time).
 *
 * @phpstan-type Status array{state: 'running'|'done'|'failed', total: int, missing: int, radius: int, stalled: int, updatedAt: int, error: string|null}
 */
final class WarmAreaStatus
{
    private const KEY = 'route-warm:status';

    /** A running status that was not updated for this long is treated as dead (worker restarted, job lost). */
    private const STALE_SECONDS = 300;

    /**
     * @return Status|null
     */
    public function get(): ?array
    {
        $value = Cache::get(self::KEY);
        if (! is_array($value) || ! in_array($value['state'] ?? null, ['running', 'done', 'failed'], true)) {
            return null;
        }
        /** @var Status $value */
        if ($value['state'] === 'running' && now()->getTimestamp() - $value['updatedAt'] > self::STALE_SECONDS) {
            $value['state'] = 'failed';
        }

        return $value;
    }

    public function isRunning(): bool
    {
        return ($this->get()['state'] ?? null) === 'running';
    }

    /**
     * @param  'running'|'done'|'failed'  $state
     * @return Status
     */
    public function put(string $state, int $total, int $missing, int $radius, int $stalled = 0, ?string $error = null): array
    {
        $status = ['state' => $state, 'total' => $total, 'missing' => $missing, 'radius' => $radius, 'stalled' => $stalled, 'updatedAt' => now()->getTimestamp(), 'error' => $error];
        Cache::put(self::KEY, $status, now()->addDays(2));

        return $status;
    }
}
