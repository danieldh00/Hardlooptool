<?php

namespace App\Domains\People;

use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Workouts per person (table person_workouts), apart from the shared training data (ADR 0028). Someone else's workouts are only
 * visible while that person shares them.
 *
 * @phpstan-import-type Found from WorkoutFinder
 */
final class PersonWorkouts
{
    private const LIST_LIMIT = 500;

    /** Beats per minute; the real maximum differs some ten beats from the estimate for most people. */
    private const MAX_ABOVE_ESTIMATE = 20;

    private const COLUMNS = ['person_workouts.id', 'person_workouts.user_id', 'users.name as person', 'sport', 'started_at', 'ended_at', 'distance_m', 'avg_hr', 'max_hr'];

    /**
     * Whether this person has workouts, also removed ones: those can still be brought back.
     */
    public function existFor(string $userId): bool
    {
        return DB::table('person_workouts')->where('user_id', $userId)->exists();
    }

    /**
     * Stores a workout. The phone sends the same days again and again, and the first of those can be cut off halfway a workout, so
     * a workout that overlaps a stored one is the same one: one with a route goes before one without, then the longest version
     * stays. A removed workout stays removed.
     *
     * @param  Found  $workout
     */
    public function store(string $userId, array $workout): void
    {
        $start = CarbonImmutable::createFromTimestampUTC($workout['start']);
        $end = CarbonImmutable::createFromTimestampUTC($workout['end']);
        $row = [
            'sport' => $workout['sport'],
            'started_at' => $start,
            'ended_at' => $end,
            'distance_m' => $workout['distance'],
            'avg_hr' => $workout['avgHr'],
            'max_hr' => $workout['maxHr'],
            'streams' => json_encode($workout['streams'], JSON_THROW_ON_ERROR),
            'received_at' => now(),
        ];
        DB::transaction(function () use ($userId, $workout, $start, $end, $row): void {
            // Two deliveries for one person at the same time wait for each other here, so neither misses the row of the other.
            DB::table('users')->where('id', $userId)->lockForUpdate()->value('id');
            $known = DB::table('person_workouts')->where('user_id', $userId)->where('started_at', '<=', $end)->where('ended_at', '>=', $start)->first(['id', 'started_at', 'ended_at', DB::raw("jsonb_typeof(streams->'ll') is not null as routed")]);
            if ($known === null) {
                DB::table('person_workouts')->insert(['id' => (string) Str::uuid(), 'user_id' => $userId, ...$row]);
            } elseif (self::better($known, $workout)) {
                DB::table('person_workouts')->where('id', $known->id)->update($row);
            }
        });
    }

    /**
     * Whether a delivered workout replaces the stored version of it.
     *
     * @param  Found  $workout
     */
    private static function better(\stdClass $known, array $workout): bool
    {
        $routed = isset($workout['streams']['ll']);
        if ($routed !== (bool) $known->routed) {
            return $routed;
        }

        return is_string($known->started_at) && is_string($known->ended_at)
            && CarbonImmutable::parse($known->ended_at)->getTimestamp() - CarbonImmutable::parse($known->started_at)->getTimestamp() <= $workout['end'] - $workout['start'];
    }

    /**
     * The own workouts and those of who shares them, newest first.
     *
     * @return list<array<string, mixed>>
     */
    public function latest(string $viewerId): array
    {
        $rows = $this->visible($viewerId)->orderByDesc('started_at')->limit(self::LIST_LIMIT)->get(self::COLUMNS);

        return array_values(array_map(static fn (\stdClass $row): array => self::present($row, $viewerId), $rows->all()));
    }

    /**
     * One workout with its series and what is needed to draw and judge it, or null when unknown, removed or not shared.
     *
     * @return array<string, mixed>|null
     */
    public function find(string $viewerId, string $id): ?array
    {
        $row = $this->visible($viewerId)->where('person_workouts.id', $id)->first([...self::COLUMNS, 'streams', 'users.athlete', 'users.birth_year']);
        if ($row === null || ! is_string($row->user_id)) {
            return null;
        }

        return [
            ...self::present($row, $viewerId),
            'athlete' => $row->athlete,
            'otherAthlete' => self::otherAthlete($row->user_id),
            'heartMax' => self::heartMax($row->user_id, is_int($row->birth_year) ? $row->birth_year : null),
            'streams' => is_string($row->streams) ? json_decode($row->streams, true) : null,
        ];
    }

    /**
     * The maximum heart rate to judge a workout with: estimated from the age (Tanaka 2001: 208 - 0.7 x age), or the highest one
     * measured when that is higher. Far above the estimate is a watch that lost the pulse. Null without a year of birth: the
     * highest of a few calm workouts would make every workout look hard.
     */
    private static function heartMax(string $userId, ?int $birthYear): ?int
    {
        if ($birthYear === null) {
            return null;
        }
        $estimate = (int) round(208 - 0.7 * (now()->year - $birthYear));
        $highest = DB::table('person_workouts')->where('user_id', $userId)->whereNull('hidden_at')->where('max_hr', '<=', $estimate + self::MAX_ABOVE_ESTIMATE)->max('max_hr');

        return max($estimate, is_int($highest) ? $highest : 0);
    }

    /** Man or woman for the drawing of the one who trained along, only when there is exactly one other account and that one shares. */
    private static function otherAthlete(string $userId): ?string
    {
        $others = DB::table('users')->leftJoin('person_feeds', 'person_feeds.user_id', '=', 'users.id')->where('users.id', '!=', $userId)->limit(2)->get(['athlete', 'shared']);
        $other = $others->count() === 1 ? $others->first() : null;

        return $other !== null && $other->shared === true && is_string($other->athlete) ? $other->athlete : null;
    }

    /** Removes an own workout; false when it is not there or belongs to someone else. */
    public function hide(string $userId, string $id): bool
    {
        return DB::table('person_workouts')->where('id', $id)->where('user_id', $userId)->whereNull('hidden_at')->update(['hidden_at' => now()]) > 0;
    }

    private function visible(string $viewerId): Builder
    {
        return DB::table('person_workouts')
            ->join('users', 'users.id', '=', 'person_workouts.user_id')
            // Whoever receives workouts through the feed of another account may have no row here.
            ->leftJoin('person_feeds', 'person_feeds.user_id', '=', 'person_workouts.user_id')
            ->whereNull('hidden_at')
            ->where(static fn (Builder $query) => $query->where('person_workouts.user_id', $viewerId)->orWhere('shared', true));
    }

    /**
     * @return array<string, mixed>
     */
    private static function present(\stdClass $row, string $viewerId): array
    {
        $start = CarbonImmutable::parse(is_string($row->started_at) ? $row->started_at : 'now')->getTimestamp();
        $end = CarbonImmutable::parse(is_string($row->ended_at) ? $row->ended_at : 'now')->getTimestamp();

        return [
            'id' => $row->id,
            'own' => $row->user_id === $viewerId,
            'person' => $row->person,
            'sport' => $row->sport,
            'startedAt' => $start * 1000,
            'seconds' => $end - $start,
            'distance' => $row->distance_m,
            'avgHr' => $row->avg_hr,
            'maxHr' => $row->max_hr,
        ];
    }
}
