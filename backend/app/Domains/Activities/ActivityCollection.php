<?php

namespace App\Domains\Activities;

use App\Support\Sync\RecordTable;
use App\Support\Sync\SyncCollection;

/**
 * Activities (Strava, Apple Health) in the sync contract. Server-written: clients never send them.
 */
final class ActivityCollection implements SyncCollection
{
    private readonly RecordTable $table;

    public function __construct()
    {
        $this->table = new RecordTable('activities', 'activities', [
            'source' => ['source', 'text'],
            'name' => ['name', 'text'],
            'sport' => ['sport', 'text'],
            'startedAt' => ['started_at', 'ms'],
            'distance' => ['distance_m', 'int'],
            'movingTime' => ['moving_s', 'int'],
            'elapsedTime' => ['elapsed_s', 'int'],
            'elevation' => ['elevation_m', 'int'],
            'avgHr' => ['avg_hr', 'int'],
            'maxHr' => ['max_hr', 'int'],
            'avgCadence' => ['avg_cadence', 'int', true],
            'calories' => ['calories', 'int', true],
            'gearId' => ['gear_ref', 'text'],
            'laps' => ['laps', 'json'],
            'bestEfforts' => ['best_efforts', 'json'],
            'detail' => ['detail', 'text'],
            'description' => ['description', 'text', true],
            'metrics' => ['metrics', 'json', true],
        ]);
    }

    public function name(): string
    {
        return 'activities';
    }

    public function limit(): int
    {
        return 10000;
    }

    public function clean(array $input): array
    {
        return ActivityCleaner::clean($input);
    }

    public function upsert(array $records): void
    {
        $this->table->upsert($records);
    }

    public function snapshot(): array
    {
        return $this->table->snapshot();
    }

    public function total(): int
    {
        return $this->table->total();
    }

    public function maxChangedAt(): int
    {
        return $this->table->maxChangedAt();
    }

    public function find(string $id): ?array
    {
        return $this->table->find($id);
    }

    public function page(int $since, ?array $after, int $limit): array
    {
        return $this->table->page($since, $after, $limit);
    }

    public function liveCount(): int
    {
        return $this->table->liveCount();
    }
}
