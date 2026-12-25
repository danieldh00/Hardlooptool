<?php

namespace App\Support\Workout;

use Carbon\CarbonImmutable;

/**
 * Which planned trainings were done on which day. A planned copy of an example training is stored in the history as the
 * example itself ('preset-<fromPreset>'), so both ids count (same rule as weekSummaries in the SPA).
 */
final class DoneDays
{
    /**
     * @param  array<string, true>  $keys  'trainingId|YYYY-MM-DD'
     */
    private function __construct(private readonly array $keys) {}

    /**
     * @param  list<array<mixed, mixed>>  $history  sync records
     */
    public static function fromHistory(array $history, string $timeZone): self
    {
        $keys = [];
        foreach ($history as $record) {
            $started = $record['startedAt'] ?? null;
            if (($record['deleted'] ?? false) === true || ! is_numeric($started) || ! is_string($record['trainingId'] ?? null)) {
                continue;
            }
            $keys[$record['trainingId'].'|'.CarbonImmutable::createFromTimestampMs((int) $started, $timeZone)->format('Y-m-d')] = true;
        }

        return new self($keys);
    }

    /**
     * @param  array<mixed, mixed>  $training
     */
    public function has(array $training, string $day): bool
    {
        $id = $training['id'] ?? null;
        $preset = $training['fromPreset'] ?? null;

        return (is_string($id) && isset($this->keys["{$id}|{$day}"]))
            || (is_string($preset) && $preset !== '' && isset($this->keys["preset-{$preset}|{$day}"]));
    }
}
