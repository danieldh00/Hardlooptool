<?php

namespace App\Domains\Profile;

use App\Support\Sync\RecordTable;
use App\Support\Sync\SyncCollection;

/**
 * The runner profile in the sync contract: a single shared record (no user column), id 'athlete'.
 */
final class ProfileCollection implements SyncCollection
{
    private readonly RecordTable $table;

    public function __construct()
    {
        $this->table = new RecordTable('profile', 'profile', [
            'raceDistance' => ['race_distance_m', 'int'],
            'raceTime' => ['race_time_s', 'int'],
            'maxHr' => ['max_hr', 'int'],
            'restHr' => ['rest_hr', 'int'],
            'goalDistance' => ['goal_distance_m', 'int'],
            'goalTime' => ['goal_time_s', 'int'],
            'daysPerWeek' => ['days_per_week', 'int'],
            'raceDate' => ['race_date', 'date'],
            'goalDate' => ['goal_date', 'date'],
            'goalName' => ['goal_name', 'text'],
            'activeProgram' => ['active_program', 'text'],
            'journey' => ['journey', 'json', true],
            'goals' => ['goals', 'json', true],
            'hrZones' => ['hr_zones', 'json', true],
            'runners' => ['runners', 'json', true],
        ]);
    }

    public function name(): string
    {
        return 'profile';
    }

    public function limit(): int
    {
        return 1;
    }

    public function clean(array $input): array
    {
        return ProfileCleaner::clean($input);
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
