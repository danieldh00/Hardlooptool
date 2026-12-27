<?php

namespace App\Domains\Profile;

use App\Support\Sport;
use App\Support\Sync\InvalidRecord;
use App\Support\Sync\JsCompat;
use App\Support\Sync\RecordMeta;

/**
 * Validation of the runner profile (race time for the zones, heart rate, goal, schedule choice),
 * ported 1-to-1 from cleanProfile in the previous implementation. Every field is optional (null = not filled in).
 */
final class ProfileCleaner
{
    /** The profile is one record with a fixed id, whatever the client sends. */
    public const ID = 'athlete';

    /** Sports that cover distance on foot or by bike. */
    public const JOURNEY_SPORTS = ['walk', 'hike', 'run', 'ride'];

    private const MAX_GOALS = 12;

    /** Key => [min, max]. */
    public const INTS = [
        'raceDistance' => [400, 100000],
        'raceTime' => [60, 24 * 3600],
        'maxHr' => [120, 230],
        'restHr' => [30, 110],
        'goalDistance' => [400, 100000],
        'goalTime' => [60, 24 * 3600],
        'daysPerWeek' => [2, 6],
    ];

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public static function clean(array $input): array
    {
        $meta = RecordMeta::check($input);
        if (JsCompat::truthy($input['deleted'] ?? null)) {
            return $meta + ['deleted' => true];
        }

        $out = $meta;
        foreach (self::INTS as $key => [$min, $max]) {
            $value = $input[$key] ?? null;
            if ($value === null || $value === '') {
                $out[$key] = null;

                continue;
            }
            $number = JsCompat::wholeNumber($value);
            if ($number === null || $number < $min || $number > $max) {
                throw new InvalidRecord("Ongeldige waarde voor {$key}");
            }
            $out[$key] = $number;
        }
        foreach (['raceDate', 'goalDate'] as $key) {
            $value = $input[$key] ?? null;
            if ($value === null || $value === '') {
                $out[$key] = null;
            } elseif (JsCompat::isDate($value)) {
                $out[$key] = $value;
            } else {
                throw new InvalidRecord("Ongeldige datum voor {$key}");
            }
        }
        $goalName = JsCompat::text($input['goalName'] ?? null, 60);
        $out['goalName'] = $goalName === '' ? null : $goalName;

        // Programme the runner follows now: id of a built-in programme, 'custom' or null (show everything).
        // Only the shape is checked, so a programme that disappears later cannot break the sync.
        $program = $input['activeProgram'] ?? null;
        if ($program === null || $program === '') {
            $out['activeProgram'] = null;
        } elseif (is_string($program) && preg_match('/^[a-z0-9][a-z0-9-]{0,39}$/', $program) === 1) {
            $out['activeProgram'] = $program;
        } else {
            throw new InvalidRecord('Ongeldige waarde voor activeProgram');
        }

        if (($input['journey'] ?? null) !== null) {
            $out['journey'] = self::journey($input['journey']);
        }
        foreach (['goals' => self::goals(...), 'hrZones' => self::hrZones(...), 'runners' => self::runners(...)] as $key => $check) {
            $value = $input[$key] ?? null;
            if ($value !== null && $value !== []) {
                $out[$key] = $check($value);
            }
        }

        return $out;
    }

    /**
     * Goals per week, month or year: kilometres, hours or number of trainings, for one sport or all (null).
     *
     * @return list<array{period: string, sport: string|null, measure: string, target: int}>
     */
    private static function goals(mixed $value): array
    {
        if (! is_array($value) || count($value) > self::MAX_GOALS) {
            throw new InvalidRecord('Ongeldige waarde voor goals');
        }
        $out = [];
        foreach ($value as $goal) {
            $period = is_array($goal) ? ($goal['period'] ?? null) : null;
            $measure = is_array($goal) ? ($goal['measure'] ?? null) : null;
            $sport = is_array($goal) ? ($goal['sport'] ?? null) : null;
            $target = is_array($goal) ? JsCompat::wholeNumber($goal['target'] ?? null) : null;
            if (! in_array($period, ['week', 'month', 'year'], true) || ! in_array($measure, ['km', 'hours', 'count'], true)
                || ($sport !== null && (! is_string($sport) || Sport::tryFrom($sport) === null)) || $target === null || $target < 1 || $target > 100000) {
                throw new InvalidRecord('Ongeldige waarde voor goals');
            }
            $out[] = ['period' => $period, 'sport' => $sport, 'measure' => $measure, 'target' => $target];
        }

        return $out;
    }

    /**
     * Who run the schema together (ADR 0032): the names, and the 5 km time of the steadier one. The race time of the profile
     * is the one of the fastest.
     *
     * @return array{fast: string|null, steady: string, steadyTime: int|null}
     */
    private static function runners(mixed $value): array
    {
        $fast = is_array($value) ? JsCompat::text($value['fast'] ?? null, 40) : '';
        $steady = is_array($value) ? JsCompat::text($value['steady'] ?? null, 40) : '';
        $time = is_array($value) ? ($value['steadyTime'] ?? null) : null;
        $seconds = $time === null ? null : JsCompat::wholeNumber($time);
        if ($steady === '' || ($time !== null && ($seconds === null || $seconds < 12 * 60 || $seconds > 75 * 60))) {
            throw new InvalidRecord('Ongeldige waarde voor runners');
        }

        return ['fast' => $fast === '' ? null : $fast, 'steady' => $steady, 'steadyTime' => $seconds];
    }

    /**
     * Upper edges in bpm of heart-rate zones 1 to 4, rising; zone 5 is everything above.
     *
     * @return list<int>
     */
    private static function hrZones(mixed $value): array
    {
        $edges = is_array($value) ? array_map(JsCompat::wholeNumber(...), array_values($value)) : [];
        $out = [];
        foreach ($edges as $edge) {
            if ($edge === null || $edge < 60 || $edge > 230 || ($out !== [] && $edge <= $out[count($out) - 1])) {
                throw new InvalidRecord('Ongeldige waarde voor hrZones');
            }
            $out[] = $edge;
        }
        if (count($out) !== 4) {
            throw new InvalidRecord('Ongeldige waarde voor hrZones');
        }

        return $out;
    }

    /**
     * The year goal: a real route that is travelled with the kilometres of the chosen sports since the start day.
     * Only the shape of the route id is checked, so a route that disappears later cannot break the sync.
     *
     * @return array{route: string, sports: list<string>, start: string}
     */
    private static function journey(mixed $value): array
    {
        $route = is_array($value) ? ($value['route'] ?? null) : null;
        $start = is_array($value) ? ($value['start'] ?? null) : null;
        $sports = is_array($value) && is_array($value['sports'] ?? null) ? $value['sports'] : [];
        $known = array_values(array_filter(self::JOURNEY_SPORTS, static fn (string $sport): bool => in_array($sport, $sports, true)));
        if (! is_string($route) || preg_match('/^[a-z0-9-]{1,40}$/', $route) !== 1 || ! is_string($start) || ! JsCompat::isDate($start) || $known === []) {
            throw new InvalidRecord('Ongeldige waarde voor journey');
        }

        return ['route' => $route, 'sports' => $known, 'start' => $start];
    }
}
