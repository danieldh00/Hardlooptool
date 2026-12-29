<?php

namespace App\Domains\Watch;

use App\Domains\Sync\SyncService;
use App\Support\Sport;
use App\Support\Workout\DoneDays;
use Carbon\CarbonImmutable;

/** What the watch app offers: today's training first, then the routes that were sent, then the coming days. */
final class WatchItems
{
    private const TIME_ZONE = 'Europe/Amsterdam';

    private const DAYS_AHEAD = 14;

    private const MAX_COMING = 5;

    private const TRIAL = 'proef';

    /** A round of a few minutes to try the watch with, also without a planning. */
    private const TRIAL_PLAN = ['name' => 'Proef 2 x 100 m', 'warmup' => ['seconds' => 60], 'blocks' => [['times' => 2, 'steps' => [
        ['purpose' => 'work', 'goal' => ['meters' => 100]], ['purpose' => 'recovery', 'goal' => ['meters' => 50]],
    ]]], 'cooldown' => ['seconds' => 30]];

    public function __construct(private readonly SyncService $sync, private readonly SentRoutes $routes) {}

    /**
     * @return list<array{id: string, kind: 'workout'|'course', name: string, when: string}>
     */
    public function all(): array
    {
        $today = CarbonImmutable::now(self::TIME_ZONE)->startOfDay();
        $planned = $this->planned($today);
        $day = $today->format('Y-m-d');
        $now = $coming = [];
        foreach ($planned as $item) {
            $line = ['id' => $item['id'], 'kind' => 'workout', 'name' => $item['name'], 'when' => self::when($item['day'], $today)];
            if ($item['day'] === $day) {
                $now[] = $line;
            } else {
                $coming[] = $line;
            }
        }

        return [
            ...$now,
            ...array_map(static fn (array $route): array => ['id' => $route['id'], 'kind' => 'course', 'name' => FitWriter::text($route['name']), 'when' => 'Route'], $this->routes->all()),
            ...array_slice($coming, 0, self::MAX_COMING),
            ['id' => self::TRIAL, 'kind' => 'workout', 'name' => self::TRIAL_PLAN['name'], 'when' => 'Om te proberen'],
        ];
    }

    /** The FIT file of an item, or null when it is gone. */
    public function file(string $id): ?string
    {
        if ($id === self::TRIAL) {
            return FitWorkout::encode(self::TRIAL_PLAN, now()->getTimestamp());
        }
        foreach ($this->routes->all() as $route) {
            if ($route['id'] === $id) {
                return FitCourse::encode($route['name'], $route['points'], $route['sentAt']);
            }
        }
        $snapshot = $this->sync->snapshot();
        $training = self::runs($snapshot)[$id] ?? null;
        if ($training === null) {
            return null;
        }
        $changed = $training['updatedAt'] ?? null;

        return FitWorkout::encode(WatchPlan::forRunners($training, $snapshot['profile'] ?? null), is_numeric($changed) ? intdiv((int) $changed, 1000) : now()->getTimestamp());
    }

    /**
     * Planned runs that were not done yet, from today, earliest first.
     *
     * @return list<array{id: string, name: string, day: string}>
     */
    private function planned(CarbonImmutable $today): array
    {
        $snapshot = $this->sync->snapshot();
        $history = is_array($snapshot['history'] ?? null) ? array_values(array_filter($snapshot['history'], 'is_array')) : [];
        $done = DoneDays::fromHistory($history, self::TIME_ZONE);
        [$from, $until] = [$today->format('Y-m-d'), $today->addDays(self::DAYS_AHEAD)->format('Y-m-d')];
        $out = [];
        foreach (self::runs($snapshot) as $id => $training) {
            foreach (is_array($training['plannedDates'] ?? null) ? $training['plannedDates'] : [] as $day) {
                if (is_string($day) && $day >= $from && $day <= $until && ! $done->has($training, $day)) {
                    $out[] = ['id' => $id, 'name' => FitWriter::text(is_string($training['name'] ?? null) ? $training['name'] : ''), 'day' => $day];
                }
            }
        }
        usort($out, static fn (array $a, array $b): int => [$a['day'], $a['name']] <=> [$b['day'], $b['name']]);

        return $out;
    }

    /**
     * @param  array<string, mixed>  $snapshot
     * @return array<string, array<mixed>> trainings by id
     */
    private static function runs(array $snapshot): array
    {
        $out = [];
        foreach (is_array($snapshot['trainings'] ?? null) ? $snapshot['trainings'] : [] as $training) {
            if (is_array($training) && is_string($training['id'] ?? null) && empty($training['deleted']) && Sport::of($training) === Sport::Run) {
                $out[$training['id']] = $training;
            }
        }

        return $out;
    }

    private static function when(string $day, CarbonImmutable $today): string
    {
        $date = CarbonImmutable::parse($day, self::TIME_ZONE);

        return match ((int) $today->diffInDays($date)) {
            0 => 'Vandaag',
            1 => 'Morgen',
            default => $date->settings(['locale' => 'nl'])->isoFormat('dd D MMM'),
        };
    }
}
