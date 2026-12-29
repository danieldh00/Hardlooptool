<?php

namespace App\Domains\Garmin;

use App\Domains\Strava\StreamAnalysis;

/** Per-second data and laps of a FIT recording in the compact form the app stores (see StreamAnalysis::compact). */
final class FitActivity
{
    // Field numbers of the FIT profile: record, session and lap messages.
    private const LAT = 0;

    private const LON = 1;

    private const ALTITUDE = 2;

    private const HEART_RATE = 3;

    private const CADENCE = 4;

    private const DISTANCE = 5;

    private const POWER = 7;

    private const ENHANCED_ALTITUDE = 78;

    private const START_TIME = 2;

    private const ELAPSED = 7;

    private const LAP_DISTANCE = 9;

    /**
     * @param  int  $startedAt  start of the activity in ms, to pick one leg out of a multisport recording
     * @param  int  $elapsed  its length in seconds, 0 when unknown
     * @return array{streams: array{t: list<int>, d: list<float>, hr: list<int|null>|null, alt: list<float|null>|null, cad: list<int|null>|null, ll: list<array{float, float}>|null, pw?: list<int|null>|null}|null, laps: list<array{start: int, end: int, distance: int, name: string|null}>|null}|null null when this is not a FIT file
     */
    public static function read(string $bytes, int $startedAt, int $elapsed): ?array
    {
        $messages = FitFile::messages($bytes);
        if ($messages === null) {
            return null;
        }
        $from = 0;
        $until = PHP_INT_MAX;
        if (count($messages[FitFile::SESSION] ?? []) > 1 && $elapsed > 0) {
            $from = intdiv($startedAt, 1000) - FitFile::EPOCH;
            $until = $from + $elapsed;
        }
        $records = array_values(array_filter(
            $messages[FitFile::RECORD] ?? [],
            static fn (array $r): bool => isset($r[FitFile::TIMESTAMP]) && $r[FitFile::TIMESTAMP] >= $from && $r[FitFile::TIMESTAMP] <= $until,
        ));
        $start = $records[0][FitFile::TIMESTAMP] ?? null;
        if ($start === null) {
            return ['streams' => null, 'laps' => null];
        }

        return ['streams' => self::streams($records, $start), 'laps' => self::laps($messages[FitFile::LAP] ?? [], $start, $from, $until)];
    }

    /**
     * @param  list<array<int, int>>  $records
     * @return array{t: list<int>, d: list<float>, hr: list<int|null>|null, alt: list<float|null>|null, cad: list<int|null>|null, ll: list<array{float, float}>|null, pw?: list<int|null>|null}|null
     */
    private static function streams(array $records, int $start): ?array
    {
        $first = null;
        foreach ($records as $record) {
            $first ??= $record[self::DISTANCE] ?? null;
        }
        // Without distance (strength, yoga) there is no pace, map or split to show; Strava has no streams for it either.
        if ($first === null) {
            return null;
        }
        $series = ['time' => [], 'distance' => [], 'heartrate' => [], 'altitude' => [], 'cadence' => [], 'latlng' => [], 'power' => []];
        $distance = $first;
        $previous = -1;
        foreach ($records as $record) {
            $time = $record[FitFile::TIMESTAMP] - $start;
            // Two records in one second, or a clock that was set back: the first one counts.
            if ($time <= $previous) {
                continue;
            }
            $previous = $time;
            $distance = max($distance, $record[self::DISTANCE] ?? $distance);
            $altitude = $record[self::ENHANCED_ALTITUDE] ?? $record[self::ALTITUDE] ?? null;
            $lat = $record[self::LAT] ?? null;
            $lon = $record[self::LON] ?? null;
            $series['time'][] = $time;
            $series['distance'][] = ($distance - $first) / 100;
            $series['heartrate'][] = $record[self::HEART_RATE] ?? null;
            $series['altitude'][] = $altitude === null ? null : $altitude / 5 - 500;
            // On foot a FIT file counts one leg per minute, as Strava does.
            $series['cadence'][] = $record[self::CADENCE] ?? null;
            $series['power'][] = $record[self::POWER] ?? null;
            // Positions are in semicircles: 2^31 is 180 degrees.
            $series['latlng'][] = $lat === null || $lon === null ? null : [$lat * 180 / 2 ** 31, $lon * 180 / 2 ** 31];
        }

        return StreamAnalysis::compact(array_map(
            static fn (array $values): ?array => array_any($values, static fn (mixed $v): bool => $v !== null) ? ['data' => $values] : null,
            $series,
        ));
    }

    /**
     * @param  list<array<int, int>>  $laps
     * @return list<array{start: int, end: int, distance: int, name: string|null}>|null
     */
    private static function laps(array $laps, int $start, int $from, int $until): ?array
    {
        $out = [];
        foreach ($laps as $lap) {
            $lapStart = $lap[self::START_TIME] ?? null;
            if ($lapStart === null || $lapStart < $from || $lapStart >= $until) {
                continue;
            }
            $begin = max(0, $lapStart - $start);
            $length = isset($lap[self::ELAPSED]) ? (int) round($lap[self::ELAPSED] / 1000) : max(0, ($lap[FitFile::TIMESTAMP] ?? $lapStart) - $lapStart);
            $out[] = ['start' => $begin, 'end' => $begin + $length, 'distance' => (int) round(($lap[self::LAP_DISTANCE] ?? 0) / 100), 'name' => null];
        }
        usort($out, static fn (array $a, array $b): int => $a['start'] <=> $b['start']);

        // One lap is the whole training: nothing to compare.
        return count($out) > 1 ? array_slice($out, 0, 300) : null;
    }
}
