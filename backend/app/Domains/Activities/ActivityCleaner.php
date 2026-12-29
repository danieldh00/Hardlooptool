<?php

namespace App\Domains\Activities;

use App\Support\Sync\InvalidRecord;
use App\Support\Sync\JsCompat;
use App\Support\Sync\RecordMeta;

/**
 * Validation of an activity from Strava, Garmin or Apple Health, ported 1-to-1 from cleanActivity in the previous
 * implementation. Only the server writes activities; clients receive them read-only in the snapshot.
 */
final class ActivityCleaner
{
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

        $startedAt = RecordMeta::moment($input['startedAt'] ?? null);
        if ($startedAt === null) {
            throw new InvalidRecord('Ongeldige starttijd');
        }
        $gearId = $input['gearId'] ?? null;
        $cadence = self::whole($input['avgCadence'] ?? null);
        $calories = self::whole($input['calories'] ?? null);
        $metrics = ActivityMetrics::clean($input['metrics'] ?? null);
        $description = JsCompat::truthy($input['description'] ?? null) ? JsCompat::multiline($input['description'], 2000) : '';

        return $meta + [
            'source' => in_array($input['source'] ?? null, ['health', 'garmin'], true) ? $input['source'] : 'strava',
            'name' => JsCompat::text(JsCompat::truthy($input['name'] ?? null) ? $input['name'] : 'Loopje', 120) ?: 'Loopje',
            'sport' => JsCompat::text($input['sport'] ?? null, 30) ?: 'Run',
            'startedAt' => $startedAt,
            'distance' => self::whole($input['distance'] ?? null),
            'movingTime' => self::whole($input['movingTime'] ?? null),
            'elapsedTime' => self::whole($input['elapsedTime'] ?? null),
            'elevation' => self::whole($input['elevation'] ?? null),
            'avgHr' => self::whole($input['avgHr'] ?? null),
            'maxHr' => self::whole($input['maxHr'] ?? null),
            'gearId' => JsCompat::truthy($gearId) ? JsCompat::text($gearId, 40) : null,
            'laps' => self::cleanLaps($input['laps'] ?? null),
            'bestEfforts' => self::cleanEfforts($input['bestEfforts'] ?? null),
            'detail' => in_array($input['detail'] ?? null, ['ok', 'none'], true) ? $input['detail'] : null,
        ] + ($cadence === null || $cadence <= 0 ? [] : ['avgCadence' => $cadence]) + ($calories === null || $calories < 0 || $calories > 30000 ? [] : ['calories' => $calories])
            + ($description === '' ? [] : ['description' => $description]) + ($metrics === null ? [] : ['metrics' => $metrics]);
    }

    /**
     * Rounded whole number, null when empty or not a number.
     */
    private static function whole(mixed $value): ?int
    {
        return $value === null || $value === '' ? null : JsCompat::roundedInt($value);
    }

    /**
     * @return list<array<string, mixed>>|null
     */
    private static function cleanLaps(mixed $laps): ?array
    {
        if (! is_array($laps) || ! array_is_list($laps) || $laps === []) {
            return null;
        }
        $out = [];
        foreach (array_slice($laps, 0, 300) as $lap) {
            $lap = is_array($lap) ? $lap : [];
            $name = $lap['name'] ?? null;
            $out[] = [
                'start' => self::whole($lap['start'] ?? null) ?? 0,
                'end' => self::whole($lap['end'] ?? null) ?? 0,
                'distance' => self::whole($lap['distance'] ?? null) ?? 0,
                'name' => JsCompat::truthy($name) ? JsCompat::text($name, 40) : null,
            ];
        }

        return $out;
    }

    /**
     * Fastest times per distance: key = metres (100-100000), value = seconds.
     *
     * @return array<int, int>|null
     */
    private static function cleanEfforts(mixed $input): ?array
    {
        if (! is_array($input) || array_is_list($input)) {
            return null;
        }
        $out = [];
        foreach ($input as $key => $value) {
            $meters = JsCompat::wholeNumber((string) $key);
            $seconds = JsCompat::roundedInt($value);
            if ($meters !== null && $meters >= 100 && $meters <= 100000 && $seconds !== null && $seconds > 0 && $seconds < 24 * 3600) {
                $out[$meters] = $seconds;
            }
        }
        ksort($out);

        return $out === [] ? null : $out;
    }
}
