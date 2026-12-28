<?php

namespace App\Domains\Activities;

use App\Support\Sync\InvalidRecord;
use App\Support\Sync\RecordMeta;

/**
 * Apple Health import (ported from POST /api/activities/import): the browser reads export.zip and sends a summary
 * per run. A run that starts within 3 minutes of a known activity is skipped. Id is `health-<start in s, base 36>`.
 */
final class HealthImporter
{
    private const SAME_RUN_MS = 3 * 60 * 1000;

    public function __construct(
        private readonly ActivityWriter $writer,
        private readonly HiddenActivities $hidden,
    ) {}

    /**
     * @param  list<mixed>  $list
     * @return array{imported: int, skipped: int}
     */
    public function import(array $list): array
    {
        $now = RecordMeta::nowMs();
        $known = [...$this->writer->liveStarts(), ...array_column($this->hidden->all(), 'startedAt')];
        $fresh = [];
        foreach ($list as $raw) {
            if (! is_array($raw) || ! is_numeric($raw['startedAt'] ?? null)) {
                continue;
            }
            $startedAt = (int) round((float) $raw['startedAt']);
            if ($startedAt <= 0 || $startedAt > $now || $this->isKnown($known, $startedAt)) {
                continue;
            }
            $record = [
                ...array_filter($raw, 'is_string', ARRAY_FILTER_USE_KEY),
                'id' => 'health-'.base_convert((string) intdiv($startedAt, 1000), 10, 36),
                'updatedAt' => $now,
                'source' => 'health',
                'sport' => 'Run',
                'laps' => null,
                'bestEfforts' => null,
                'detail' => null,
            ];
            try {
                $this->writer->clean($record);
            } catch (InvalidRecord) {
                continue;
            }
            $known[] = $startedAt;
            $fresh[] = $record;
        }
        $this->writer->write($fresh);

        return ['imported' => count($fresh), 'skipped' => count($list) - count($fresh)];
    }

    /**
     * @param  list<int>  $known
     */
    private function isKnown(array $known, int $startedAt): bool
    {
        foreach ($known as $t) {
            if (abs($t - $startedAt) <= self::SAME_RUN_MS) {
                return true;
            }
        }

        return false;
    }
}
