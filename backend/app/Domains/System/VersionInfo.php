<?php

namespace App\Domains\System;

use Carbon\CarbonImmutable;

/**
 * What the settings screen shows: the running version, the newest release and the last update request.
 */
final class VersionInfo
{
    /** A request nobody picked up within this many minutes is shown as stalled (timer missing on the host). */
    private const STALLED_AFTER_MINUTES = 5;

    /** A request older than this is no longer treated as running, so a dead task never blocks a new update. */
    public const BUSY_FOR_MINUTES = 30;

    public function __construct(private readonly LatestRelease $latest) {}

    public function current(): string
    {
        $version = config('app.version');

        return is_string($version) ? $version : '0.0.0';
    }

    /**
     * @return array<string, mixed>
     */
    public function get(): array
    {
        $version = $this->current();
        $channel = config('app.channel');
        $channel = is_string($channel) && in_array($channel, ['stable', 'master'], true) ? $channel : null;
        $latest = $this->latest->cached();
        $released = preg_match('/^\d+\.\d+\.\d+$/', $version) === 1;

        return [
            'version' => $version,
            'commit' => preg_match('/^0\.0\.0-([0-9a-f]{7,40})$/', $version, $m) === 1 ? $m[1] : null,
            'channel' => $channel,
            'latest' => $latest,
            // Only a stable stack follows releases; on master every build counts, so there is nothing to compare.
            'updateAvailable' => $channel === 'stable' && $latest !== null && $released ? version_compare($latest['version'], $version, '>') : null,
            'update' => $this->lastRequest(),
        ];
    }

    public function busy(): bool
    {
        return UpdateRequest::query()
            ->whereIn('status', ['pending', 'running'])
            ->where('requested_at', '>', CarbonImmutable::now()->subMinutes(self::BUSY_FOR_MINUTES))
            ->exists();
    }

    /**
     * @return array<string, mixed>|null
     */
    private function lastRequest(): ?array
    {
        $request = UpdateRequest::query()->orderByDesc('requested_at')->first();
        if ($request === null) {
            return null;
        }
        $stalled = $request->status === 'pending' && $request->requested_at->lt(CarbonImmutable::now()->subMinutes(self::STALLED_AFTER_MINUTES));

        return [
            'status' => $request->status,
            'stalled' => $stalled,
            'fromVersion' => $request->from_version,
            'message' => $request->message,
            'requestedAt' => $request->requested_at->getTimestampMs(),
            'finishedAt' => $request->finished_at?->getTimestampMs(),
        ];
    }
}
